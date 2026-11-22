export type MarketplaceId = 'amazon' | 'shopify' | 'ebay' | 'etsy';
export type ConfidenceStatus = 'verified' | 'needs_review' | 'missing_required';
export type StudioWorkflowMode = 'amazon_white_hero' | 'ad_style_transfer' | 'lifestyle_studio';
export type StudioEnginePreference = 'auto' | 'gemini' | 'comfyui' | 'local_fallback';
export type StudioQualityMode = 'pristine' | 'fast';
export type ProductScale = 'tabletop_small' | 'tabletop_medium' | 'apparel' | 'large_floor';
export type OverlayLayoutMode = 'clean' | 'card' | 'top' | 'bottom';

export interface ScenePreset {
  label: string;
  prompt: string;
}

export interface BrandDNA {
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
}

export const DEFAULT_BRAND_DNA: BrandDNA = {
  brand_name: 'Social Scope Studio',
  tagline: 'Snap once. Sell everywhere.',
  primary_color: '#D97757',
  secondary_color: '#D8C3A5',
  canvas_color: '#0F0E0D',
  light_color: '#FAF7F2',
  display_font: 'Playfair Display',
  body_font: 'DM Sans',
  tone_of_voice: ['Sharp', 'Direct', 'Practical', 'Encouraging'],
  lighting_style: 'Warm architectural natural side-lighting with refined editorial shadows',
  default_currency: 'EUR',
  gpsr_responsible_party: '',
};

export interface FieldSuggestion {
  value: string;
  rationale: string;
}

export interface ListingField {
  key: string;
  label: string;
  value: unknown;
  status: ConfidenceStatus;
  confidence: number;
  required: boolean;
  suggestions: FieldSuggestion[];
  marketplace_rule: string;
  help_text: string;
}

export interface CanonicalProduct {
  id: string;
  source_type: 'instagram' | 'upload' | 'demo';
  source_post_id?: string | null;
  source_caption: string;
  title: string;
  brand: string;
  description: string;
  bullet_points: string[];
  category: string;
  color: string;
  material: string;
  dimensions_cm: string;
  weight_grams: number | null;
  price: number | null;
  currency: string;
  sku: string;
  quantity: number;
  condition: string;
  tags: string[];
  who_made: string;
  when_made: string;
  gpsr_contact: string;
  image_urls: string[];
  product_scale?: ProductScale;
  ad_headline?: string;
  ad_subtext?: string;
  ad_cta?: string;
  scene_presets?: ScenePreset[];
  field_confidence: Record<string, number>;
}

export interface MarketplaceValidationResult {
  marketplace: MarketplaceId;
  display_name: string;
  schema_version: string;
  ready_score_pct: number;
  required_filled: number;
  required_total: number;
  missing_required_count: number;
  needs_review_count: number;
  verified_count: number;
  fields: ListingField[];
  issues: string[];
  image_requirements: string[];
  api_payload: Record<string, unknown>;
  csv_preview: string;
}

export interface ExtractResponse {
  provider: 'gemini' | 'demo_fallback';
  product: CanonicalProduct;
  validations: Record<MarketplaceId, MarketplaceValidationResult>;
  warnings: string[];
}

export interface ImageComplianceReport {
  width: number;
  height: number;
  min_side_ok: boolean;
  white_background_pass: boolean;
  border_mean_rgb: [number, number, number];
  subject_fill_ratio: number;
  fill_ratio_pass: boolean;
  overall_pass: boolean;
  notes: string[];
}

export interface QualityAuditReport {
  passed: boolean;
  score: number;
  product_fidelity_ok: boolean;
  lighting_match_ok: boolean;
  artifacts_found: string[];
  fix_hint: string;
  auto_retried: boolean;
}

export interface StudioGenerateResponse {
  engine_used: 'gemini' | 'comfyui' | 'local_fallback';
  mode: StudioWorkflowMode;
  image_base64: string;
  mime_type: string;
  compliance: ImageComplianceReport;
  quality_audit?: QualityAuditReport | null;
  workflow_template: string | null;
  notes: string[];
}

export interface DemoInstagramPost {
  id: string;
  instagram_handle: string;
  posted_at: string;
  likes?: number;
  caption: string;
  title?: string;
  category?: string;
  preview_data_url?: string;
  media_url?: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  engines: {
    studio_auto_priority?: 'comfyui_first' | 'gemini_first';
    gemini_configured: boolean;
    gemini_text_model: string;
    gemini_image_model: string;
    comfyui_online: boolean;
    comfyui_base_url: string | null;
    comfyui_gpu?: string | null;
    comfyui_checkpoint?: string | null;
    comfyui_kontext_ready?: boolean;
    comfyui_rmbg_ready?: boolean;
    instagram_graph_connected: boolean;
    demo_mode_enabled: boolean;
  };
  marketplaces: MarketplaceId[];
}

export interface SafetyScanResult {
  safe: boolean;
  blocked: boolean;
  modelReady: boolean;
  confidence: number;
  durationMs: number;
  reason?: string;
  topClass?: string;
}

export interface StudioProgressEvent {
  stage: 'routing' | 'cutout' | 'staging' | 'sampling' | 'compliance' | 'done';
  percent: number;
  label: string;
  detail?: string;
  engine: 'auto' | 'comfyui' | 'gemini' | 'local_fallback';
  step?: number;
  total_steps?: number;
}

export interface CreativeOverlayState {
  showHeader: boolean;
  headerText: string;
  showSubtext: boolean;
  subtext: string;
  showCta: boolean;
  ctaText: string;
  showLogo: boolean;
  fontFamily: 'Playfair Display' | 'DM Sans';
  accentColor: string;
  textColor: string;
  position: 'top' | 'bottom';
  layout: OverlayLayoutMode;
}
