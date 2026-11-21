import { RxJsonSchema } from 'rxdb';

export interface DraftListingDocType {
  id: string;
  updated_at: number;
  title: string;
  category: string;
  product_json: string;
  source_image_data_url: string;
  hero_image_data_url: string;
}

export const draftListingSchema: RxJsonSchema<DraftListingDocType> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 80 },
    updated_at: { type: 'number', multipleOf: 1, minimum: 0, maximum: 9999999999999 },
    title: { type: 'string' },
    category: { type: 'string' },
    product_json: { type: 'string' },
    source_image_data_url: { type: 'string' },
    hero_image_data_url: { type: 'string' },
  },
  required: ['id', 'updated_at', 'title', 'category', 'product_json', 'source_image_data_url', 'hero_image_data_url'],
  indexes: ['updated_at'],
};
