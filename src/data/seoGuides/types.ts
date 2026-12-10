export interface SeoSectionLink {
  label: string;
  href: string;
}

export interface SeoArticleSubsection {
  h3: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface SeoArticleSection {
  h2: string;
  paragraphs: string[];
  bullets?: string[];
  subsections?: SeoArticleSubsection[];
  checklist?: {
    title: string;
    items: string[];
  };
  links?: SeoSectionLink[];
}

export interface SeoGuideContent {
  slug: string;
  beforeListingsSections: SeoArticleSection[];
  afterListingsSections: SeoArticleSection[];
  closingHeading: string;
  closingSummary: string;
}
