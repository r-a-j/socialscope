import { RxJsonSchema } from 'rxdb';

export interface StudioAssetDocType {
  id: string;
  product_id: string;
  created_at: number;
  mode: 'amazon_white_hero' | 'ad_style_transfer' | 'lifestyle_studio';
  aspect_ratio: '1:1' | '4:5' | '9:16';
  prompt: string;
  image_data_url: string;
  mime_type: string;
  width: number;
  height: number;
  white_bg_pass: boolean;
  subject_fill_ratio: number;
  overall_pass: boolean;
  quality_score: number;
  quality_passed: boolean;
  auto_retried: boolean;
  engine_used: 'gemini' | 'comfyui' | 'local_fallback';
}

export const studioAssetSchema: RxJsonSchema<StudioAssetDocType> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 80 },
    product_id: { type: 'string', maxLength: 80 },
    created_at: { type: 'number', multipleOf: 1, minimum: 0, maximum: 9999999999999 },
    mode: { type: 'string', enum: ['amazon_white_hero', 'ad_style_transfer', 'lifestyle_studio'] },
    aspect_ratio: { type: 'string', enum: ['1:1', '4:5', '9:16'] },
    prompt: { type: 'string' },
    image_data_url: { type: 'string' },
    mime_type: { type: 'string' },
    width: { type: 'number' },
    height: { type: 'number' },
    white_bg_pass: { type: 'boolean' },
    subject_fill_ratio: { type: 'number' },
    overall_pass: { type: 'boolean' },
    quality_score: { type: 'number' },
    quality_passed: { type: 'boolean' },
    auto_retried: { type: 'boolean' },
    engine_used: { type: 'string', enum: ['gemini', 'comfyui', 'local_fallback'] },
  },
  required: [
    'id',
    'product_id',
    'created_at',
    'mode',
    'aspect_ratio',
    'prompt',
    'image_data_url',
    'mime_type',
    'width',
    'height',
    'white_bg_pass',
    'subject_fill_ratio',
    'overall_pass',
    'quality_score',
    'quality_passed',
    'auto_retried',
    'engine_used',
  ],
  indexes: ['product_id', ['product_id', 'created_at']],
};
