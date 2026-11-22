import { RxJsonSchema } from 'rxdb';

export interface SettingsDocType {
  id: string;
  theme: 'dark' | 'light';
  studio_engine: 'auto' | 'gemini' | 'comfyui' | 'local_fallback';
  auto_qa: boolean;
  brand_name: string;
  tagline: string;
  primary_color: string;
  secondary_color: string;
  canvas_color: string;
  light_color: string;
  display_font: string;
  body_font: string;
  tone_of_voice: string[];
  lighting_style: string;
  default_currency: string;
  gpsr_responsible_party: string;
  updated_at: number;
}

export const settingsSchema: RxJsonSchema<SettingsDocType> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 64 },
    theme: { type: 'string', enum: ['dark', 'light'] },
    studio_engine: { type: 'string', enum: ['auto', 'gemini', 'comfyui', 'local_fallback'] },
    auto_qa: { type: 'boolean' },
    brand_name: { type: 'string' },
    tagline: { type: 'string' },
    primary_color: { type: 'string' },
    secondary_color: { type: 'string' },
    canvas_color: { type: 'string' },
    light_color: { type: 'string' },
    display_font: { type: 'string' },
    body_font: { type: 'string' },
    tone_of_voice: { type: 'array', items: { type: 'string' } },
    lighting_style: { type: 'string' },
    default_currency: { type: 'string' },
    gpsr_responsible_party: { type: 'string' },
    updated_at: { type: 'number' },
  },
  required: [
    'id',
    'theme',
    'studio_engine',
    'auto_qa',
    'brand_name',
    'tagline',
    'primary_color',
    'secondary_color',
    'canvas_color',
    'light_color',
    'display_font',
    'body_font',
    'tone_of_voice',
    'lighting_style',
    'default_currency',
    'gpsr_responsible_party',
    'updated_at',
  ],
};
