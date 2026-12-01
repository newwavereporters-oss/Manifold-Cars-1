export const PARTNERSHIP_WHATSAPP_URL =
  'https://wa.me/2348169664607?text=Hello+MANIFOLD+team,+I%E2%80%99m+interested+in+discussing+a+partnership+opportunity+with+MANIFOLD+Auto+Ecosystem.+I+would+like+to+book+a+meeting+with+your+leadership+and+development+team.&utm_source=chatgpt.com';

export interface EcosystemComponentItem {
  number: string;
  id: 'marketplace' | 'mechanics' | 'security' | 'game';
  title: string;
  summary: string;
  ctaLabel?: string;
  route?: string;
}

export const ECOSYSTEM_COMPONENTS: EcosystemComponentItem[] = [
  {
    number: '01',
    id: 'marketplace',
    title: 'Automotive Marketplace',
    summary:
      'Structured vehicle discovery, side-by-side comparison, dealer storefronts, and guided purchase enquiries designed to bring clarity to buying and selling cars in Nigeria.',
    ctaLabel: 'Explore Marketplace',
    route: '/car-marketplace',
  },
  {
    number: '02',
    id: 'mechanics',
    title: 'Mechanic Network',
    summary:
      'An emerging network connecting drivers and buyers with trusted workshops, diagnostic specialists, and ongoing maintenance support across the vehicle ownership lifecycle.',
    ctaLabel: 'View Services',
    route: '/services',
  },
  {
    number: '03',
    id: 'security',
    title: 'Vehicle Tracker & Security Network',
    summary:
      'Designed to integrate tracking, telematics, and security service providers directly into the MANIFOLD ecosystem to support vehicle protection and owner peace of mind.',
  },
  {
    number: '04',
    id: 'game',
    title: 'Driving Game & Interactive Experience',
    summary:
      'Our interactive 3D driving environment (MANIFOLD WORLD) engages automotive audiences organically and connects interactive exploration with featured vehicles and dealerships.',
    ctaLabel: 'Open 3D World',
    route: '/3d-world',
  },
];
