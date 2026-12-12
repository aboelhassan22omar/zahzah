import fs from 'node:fs/promises';
import { cleanHandle } from '../media/brandKit.js';
import path from 'node:path';
import { describeError, UnusableOutputError } from '../ai/errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from '../ai/geminiClient.js';
import { config } from '../config/env.js';
import { canRenderGraphics, checkFfmpegAvailable, runFfmpeg } from '../media/ffmpeg.js';
import { mediaPath, sanitizeSlug, uniqueBaseName } from '../media/mediaFiles.js';
import { publishMedia } from '../media/mediaStorage.js';
import { CANVAS, renderPoster, type AspectRatio } from '../media/poster.js';
import type { ImageGenerationRequest, ImageGenerationResponse } from '../types/index.js';
import { renderFashionPoster, type FashionLayout, type Promises } from '../media/fashionPoster.js';
import type { BrandKit } from '../media/brandKit.js';
import type { ProductFacts, Shot } from '../media/productSource.js';

/** A fashion brand's post: its real product pictures, never a generated garment. */
export interface FashionImageExtras {
  fashion?: {
    kit: BrandKit;
    product?: ProductFacts;
    shots: Shot[];
    layout: FashionLayout;
    promises?: Promises;
  };
}

const DRAWN_MODEL = 'orbit-poster';

async function generatePhoto(prompt: string, aspectRatio: AspectRatio): Promise<{ bytes: Buffer; mimeType: string; model: string }> {
  const model = currentGeminiModel(config.geminiImageModel);
  const response = await geminiClient().models.generateContent({
    model,
    contents: prompt,
    config: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio },
      abortSignal: AbortSignal.timeout(120_000),
    },
  });
  const image = response.candidates?.[0]?.content?.parts?.find(
    // Thinking models also return draft images; those are marked as thoughts.
    (part) => part.inlineData?.data && !part.thought
  )?.inlineData;
  if (!image?.data) throw new UnusableOutputError('the model returned no image');
  return {
    bytes: Buffer.from(image.data, 'base64'),
    mimeType: image.mimeType || 'image/png',
    model: response.modelVersion || model,
  };
}

function extensionFor(mimeType: string): string {
  if (/jpe?g/.test(mimeType)) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  return 'png';
}

/**
 * Live: a Gemini photo cropped to the exact canvas, with the headline typeset by us because
 * image models misspell Arabic. Otherwise: a drawn poster in the brand colour.
 */
export async function generateBrandImage(req: ImageGenerationRequest & FashionImageExtras): Promise<ImageGenerationResponse> {
  await fs.mkdir(config.mediaOutputDir, { recursive: true });

  const aspectRatio: AspectRatio = req.aspectRatio && req.aspectRatio in CANVAS ? req.aspectRatio : '1:1';
  const { width, height } = CANVAS[aspectRatio];
  const projectName = req.projectName?.trim() || 'Pocket Pager';
  const slug = sanitizeSlug(req.projectSlug || req.projectName, 'pocket-pager');
  const base = uniqueBaseName(slug);
  const prompt = req.prompt.trim().slice(0, 2000);
  const headline = req.headline?.trim();
  const promptUsed =
    `${prompt}\n\nCommercial photograph for an Egyptian brand's social post, ${aspectRatio} framing. ` +
    `${headline ? 'Keep the upper third calm and uncluttered; a headline is added there later. ' : ''}` +
    'No text, letters, numbers, logos, prices, QR codes or watermarks anywhere in the picture.';

  const poster = {
    aspectRatio,
    projectName,
    businessHint: `${slug} ${projectName} ${req.industry ?? ''}`,
    headline: headline || projectName,
    subheadline: req.subheadline,
    ctaText: req.ctaText,
    brandColor: req.brandColor,
    brandAccent: req.brandAccent,
    brandStyle: req.brandStyle,
    handle: cleanHandle(req.brandHandle),
    seed: `${slug}|${headline ?? ''}|${prompt}`,
  };
  const pngPath = mediaPath(`${base}-poster.png`);
  const jpgPath = mediaPath(`${base}-poster.jpg`);

  const respond = async (
    result: Pick<ImageGenerationResponse, 'mode' | 'model' | 'notes'>
  ): Promise<ImageGenerationResponse> => {
    const png = await publishMedia(pngPath);
    const jpeg = await publishMedia(jpgPath);
    return {
      ...result,
      filePath: pngPath,
      mimeType: 'image/png',
      promptUsed,
      publicUrl: png.publicUrl,
      jpegPublicUrl: jpeg.publicUrl,
    };
  };

  const fashion = req.fashion;
  if (fashion?.product && fashion.shots.length > 0 && canRenderGraphics()) {
    const layout = await renderFashionPoster(
      {
        layout: fashion.layout,
        aspectRatio,
        kit: fashion.kit,
        product: fashion.product,
        shots: fashion.shots,
        headline,
        cta: req.ctaText,
        promises: fashion.promises,
      },
      [pngPath, jpgPath]
    );
    return respond({
      mode: 'demo',
      model: `orbit-fashion-${layout}`,
      notes: `Poster "${layout}" built from real pictures of ${fashion.product.slug} (${fashion.product.source}).`,
    });
  }

  let problem = config.aiDemoMode ? 'AI demo mode is on' : 'GEMINI_API_KEY is not set';
  // Clothing is never invented by an image model: without real pictures a fashion brand gets the drawn poster.
  // Image generation is not in the free Gemini tier (429 since 2026-12-04): only with GEMINI_IMAGES=on.
  const imagesOn = /^(on|true|1)$/i.test(process.env.GEMINI_IMAGES ?? '');
  if (fashion) problem = 'fashion brand without product pictures';
  else if (geminiEnabled() && !imagesOn) problem = 'Gemini image generation is off (free tier; set GEMINI_IMAGES=on with billing)';
  else if (geminiEnabled()) {
    try {
      const photo = await generatePhoto(promptUsed, aspectRatio);
      const photoExtension = extensionFor(photo.mimeType);
      if (!checkFfmpegAvailable()) {
        const rawPath = mediaPath(`${base}-photo.${photoExtension}`);
        await fs.writeFile(rawPath, photo.bytes);
        const { publicUrl } = await publishMedia(rawPath);
        return {
          mode: 'live',
          filePath: rawPath,
          mimeType: photo.mimeType,
          promptUsed,
          model: photo.model,
          publicUrl,
          notes: 'Photo saved as delivered: ffmpeg was not found, so it was not resized and has no headline.',
        };
      }
      const rawPath = path.join(config.mediaOutputDir, `${base}-source.${photoExtension}`);
      const photoPath = mediaPath(`${base}-photo.png`);
      try {
        await fs.writeFile(rawPath, photo.bytes);
        await runFfmpeg([
          '-protocol_whitelist', 'file,pipe', '-i', rawPath,
          '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1,format=rgb24`,
          '-frames:v', '1', '-update', '1', photoPath,
        ]);
      } finally {
        await fs.rm(rawPath, { force: true });
      }
      if (headline && canRenderGraphics()) {
        await renderPoster({ ...poster, photoPath }, [pngPath, jpgPath]);
      } else {
        await fs.copyFile(photoPath, pngPath);
        await runFfmpeg(['-i', photoPath, '-pix_fmt', 'yuvj420p', '-q:v', '2', '-frames:v', '1', '-update', '1', jpgPath]);
      }
      return await respond({
        mode: 'live',
        model: photo.model,
        notes: headline ? 'Gemini photo with the headline typeset on top.' : 'Gemini photo.',
      });
    } catch (error) {
      problem = describeError(error);
      console.error(`[image] Gemini image generation failed: ${problem}`);
    }
  }

  if (!canRenderGraphics()) {
    throw new Error('No image could be created: ffmpeg or the bundled fonts are missing on this server.');
  }
  await renderPoster(poster, [pngPath, jpgPath]);
  return respond({
    mode: 'demo',
    model: DRAWN_MODEL,
    notes: `Poster drawn locally in the brand colour (${problem}).`,
  });
}
