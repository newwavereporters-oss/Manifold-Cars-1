import { SEO_HUB_GUIDES } from '../seoHubMeta';
import { MARKETPLACE_BUYING_GUIDES } from './marketplaceBuyingGuides';
import { SEGMENT_BRAND_GUIDES } from './segmentBrandGuides';
import { MAINTENANCE_INSPECTION_GUIDES } from './maintenanceInspectionGuides';
import { SeoGuideContent } from './types';

export type { SeoArticleSection, SeoArticleSubsection, SeoGuideContent, SeoSectionLink } from './types';

const ALL_SEO_GUIDE_CONTENT: Record<string, SeoGuideContent> = {
  ...MARKETPLACE_BUYING_GUIDES,
  ...SEGMENT_BRAND_GUIDES,
  ...MAINTENANCE_INSPECTION_GUIDES,
};

export function getSeoGuideContentBySlug(slug: string): SeoGuideContent | undefined {
  return ALL_SEO_GUIDE_CONTENT[slug];
}

export function getAllSeoGuideContents(): SeoGuideContent[] {
  return Object.values(ALL_SEO_GUIDE_CONTENT);
}

/**
 * Counts rendered editorial words (excluding car listing cards & nav chrome)
 * across intro summary, sections, subsections, checklists, closing CTA, and FAQs.
 */
export function countSeoGuideWords(slug: string): number {
  const meta = SEO_HUB_GUIDES.find((g) => g.slug === slug);
  const content = ALL_SEO_GUIDE_CONTENT[slug];
  if (!meta || !content) return 0;

  const chunks: string[] = [
    meta.h1,
    meta.introSummary,
    content.closingHeading,
    content.closingSummary,
  ];

  const collectSections = (sections: SeoGuideContent['beforeListingsSections']) => {
    for (const sec of sections) {
      chunks.push(sec.h2);
      chunks.push(...sec.paragraphs);
      if (sec.bullets) chunks.push(...sec.bullets);
      if (sec.subsections) {
        for (const sub of sec.subsections) {
          chunks.push(sub.h3);
          chunks.push(...sub.paragraphs);
          if (sub.bullets) chunks.push(...sub.bullets);
        }
      }
      if (sec.checklist) {
        chunks.push(sec.checklist.title);
        chunks.push(...sec.checklist.items);
      }
    }
  };

  collectSections(content.beforeListingsSections);
  collectSections(content.afterListingsSections);

  for (const faq of meta.faqs) {
    chunks.push(faq.question, faq.answer);
  }

  return chunks
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}
