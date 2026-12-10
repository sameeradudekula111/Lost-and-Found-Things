import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { getUploadsDir, type InternalItemRow } from './db.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid key in Settings > Secrets to run Gemini AI analysis.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function loadItemImagePart(
  imageUrl: string | null
): { inlineData: { mimeType: string; data: string } } | null {
  if (!imageUrl) return null;

  let resolvedPath: string | null = null;
  if (imageUrl.startsWith('/uploads/')) {
    const safeName = path.basename(imageUrl);
    resolvedPath = path.join(getUploadsDir(), safeName);
  } else if (imageUrl.startsWith('/src/assets/images/')) {
    const rel = imageUrl.slice(1);
    const devPath = path.resolve(process.cwd(), rel);
    const prodPath = path.resolve(process.cwd(), 'dist', rel);
    resolvedPath = fs.existsSync(devPath) ? devPath : prodPath;
  }

  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    return null;
  }

  const bytes = fs.readFileSync(resolvedPath);
  return {
    inlineData: {
      mimeType: getMimeType(resolvedPath),
      data: bytes.toString('base64'),
    },
  };
}

export interface GeminiMatchAnalysis {
  aiScore: number;
  reasoning: string;
  keySimilarities: string[];
  keyDifferences: string[];
  suggestedCheck: string;
}

export interface GeminiPhotoAnalysis {
  suggestedTitle: string;
  suggestedCategory: string;
  suggestedDescription: string;
  suggestedVerificationQuestion: string;
}

const VALID_CATEGORIES = [
  'Electronics',
  'Bags & Wallets',
  'Bottles & Gear',
  'ID & Cards',
  'Keys & Accessories',
  'Books & Notes',
  'Eyewear',
  'Other',
];

/**
 * Uses Gemini multimodal vision + reasoning to analyze a single uploaded item
 * photo and suggest structured report fields for the student.
 */
export async function analyzeItemPhotoWithGemini(
  base64Data: string,
  mimeType: string
): Promise<GeminiPhotoAnalysis> {
  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text:
            'Inspect this lost/found campus item photo carefully. Identify what the item is, its color, brand/markings if visible, material, and distinctive visual details. Choose the closest category from: ' +
            VALID_CATEGORIES.join(', ') +
            '. Also suggest one private ownership verification question a finder/owner could use without giving away the answer in the question.',
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedTitle: {
            type: Type.STRING,
            description: 'Concise 3-7 word item title (e.g., Navy Blue Insulated Water Bottle).',
          },
          suggestedCategory: {
            type: Type.STRING,
            description: `Must be one of: ${VALID_CATEGORIES.join(', ')}.`,
          },
          suggestedDescription: {
            type: Type.STRING,
            description: '2-3 clear sentences describing visible features, color, wear, and accessories.',
          },
          suggestedVerificationQuestion: {
            type: Type.STRING,
            description: 'A private question about a specific visible or internal detail to confirm ownership.',
          },
        },
        required: [
          'suggestedTitle',
          'suggestedCategory',
          'suggestedDescription',
          'suggestedVerificationQuestion',
        ],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty response when analyzing the photo.');
  }
  const parsed = JSON.parse(raw) as GeminiPhotoAnalysis;
  if (!VALID_CATEGORIES.includes(parsed.suggestedCategory)) {
    parsed.suggestedCategory = 'Other';
  }
  return parsed;
}

/**
 * Compares a Lost item and a Found item using Gemini multimodal reasoning
 * across both their text metadata AND uploaded photographs (when present).
 */
export async function compareItemsWithGemini(
  lostItem: InternalItemRow,
  foundItem: InternalItemRow
): Promise<GeminiMatchAnalysis> {
  const ai = getGeminiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  const lostImage = loadItemImagePart(lostItem.image_url);
  const foundImage = loadItemImagePart(foundItem.image_url);

  if (lostImage) {
    parts.push({ text: 'Image 1 (Lost Item Photo):' });
    parts.push(lostImage);
  }
  if (foundImage) {
    parts.push({ text: 'Image 2 (Found Item Photo):' });
    parts.push(foundImage);
  }

  parts.push({
    text: `You are an impartial campus Lost & Found Detective evaluator. Compare the Lost Item report and the Found Item report below (including any attached images). Never invent details not present in the reports or photos.

LOST ITEM (${lostItem.id}):
- Title: ${lostItem.title}
- Category: ${lostItem.category}
- Location: ${lostItem.location}
- Date Lost: ${lostItem.date_occurred}
- Description: ${lostItem.description}
- Has Photo: ${lostImage ? 'Yes (Image 1)' : 'No'}

FOUND ITEM (${foundItem.id}):
- Title: ${foundItem.title}
- Category: ${foundItem.category}
- Location: ${foundItem.location}
- Date Found: ${foundItem.date_occurred}
- Description: ${foundItem.description}
- Has Photo: ${foundImage ? 'Yes (Image 2)' : 'No'}

Score how likely these two reports describe the exact same physical object on a 0-100 scale, explain your reasoning clearly for a student, list similarities and differences, and suggest one practical private verification question for safe handoff.`,
  });

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          aiScore: {
            type: Type.INTEGER,
            description: 'Likelihood from 0 to 100 that both reports refer to the same physical object.',
          },
          reasoning: {
            type: Type.STRING,
            description: 'Clear 2-3 sentence explanation referencing visual and contextual evidence.',
          },
          keySimilarities: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Specific matching visual or contextual details.',
          },
          keyDifferences: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Any discrepancies or missing evidence to double-check.',
          },
          suggestedCheck: {
            type: Type.STRING,
            description: 'A private question the finder/desk should ask the claimant before handoff.',
          },
        },
        required: [
          'aiScore',
          'reasoning',
          'keySimilarities',
          'keyDifferences',
          'suggestedCheck',
        ],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty response during item comparison.');
  }

  const parsed = JSON.parse(raw) as GeminiMatchAnalysis;
  parsed.aiScore = Math.max(0, Math.min(100, Math.round(Number(parsed.aiScore) || 0)));
  return parsed;
}
