import { RxJsonSchema } from 'rxdb';

export interface ProductDocType {
  id: string;
  created_at: number;
  updated_at: number;
  status: 'draft' | 'ready';
  title: string;
  category: string;
  brand: string;
  price: number;
  currency: string;
  source_image_data_url: string;
  source_image_mime: string;
  style_ref_data_url: string;
  style_ref_mime: string;
  active_asset_id: string;
  hero_image_data_url: string;
  asset_count: number;
  readiness_avg_pct: number;
  product_json: string;
  overlay_json: string;
}

export const productSchema: RxJsonSchema<ProductDocType> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 80 },
    created_at: { type: 'number', multipleOf: 1, minimum: 0, maximum: 9999999999999 },
    updated_at: { type: 'number', multipleOf: 1, minimum: 0, maximum: 9999999999999 },
    status: { type: 'string', enum: ['draft', 'ready'] },
    title: { type: 'string' },
    category: { type: 'string' },
    brand: { type: 'string' },
    price: { type: 'number' },
    currency: { type: 'string' },
    source_image_data_url: { type: 'string' },
    source_image_mime: { type: 'string' },
    style_ref_data_url: { type: 'string' },
    style_ref_mime: { type: 'string' },
    active_asset_id: { type: 'string' },
    hero_image_data_url: { type: 'string' },
    asset_count: { type: 'number' },
    readiness_avg_pct: { type: 'number' },
    product_json: { type: 'string' },
    overlay_json: { type: 'string' },
  },
  required: [
    'id',
    'created_at',
    'updated_at',
    'status',
    'title',
    'category',
    'brand',
    'price',
    'currency',
    'source_image_data_url',
    'source_image_mime',
    'style_ref_data_url',
    'style_ref_mime',
    'active_asset_id',
    'hero_image_data_url',
    'asset_count',
    'readiness_avg_pct',
    'product_json',
    'overlay_json',
  ],
  indexes: ['updated_at'],
};
