import { Product, ProductType } from '../types';

export interface ItemTypeMeta {
  value: ProductType;
  label: string;
  shortLabel: string;
  defaultUnit: string;
  defaultTrackStock: boolean;
  badgeClass: string;
  group: 'goods' | 'service' | 'electronics' | 'medical' | 'raw';
}

export const ITEM_TYPES: ItemTypeMeta[] = [
  {
    value: 'Product',
    label: 'General Product',
    shortLabel: 'Product',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    group: 'goods',
  },
  {
    value: 'SparePart',
    label: 'Spare Part',
    shortLabel: 'Spare Part',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    group: 'goods',
  },
  {
    value: 'Service',
    label: 'Service / Repair / Labour',
    shortLabel: 'Service',
    defaultUnit: 'service',
    defaultTrackStock: false,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    group: 'service',
  },
  {
    value: 'Automobile',
    label: 'Automobile Parts & Service',
    shortLabel: 'Auto',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    group: 'goods',
  },
  {
    value: 'Computer',
    label: 'Computer & IT Parts',
    shortLabel: 'Computer',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    group: 'electronics',
  },
  {
    value: 'Audio',
    label: 'Amplifiers & Speakers',
    shortLabel: 'Audio',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    group: 'electronics',
  },
  {
    value: 'Electronics',
    label: 'Electronics',
    shortLabel: 'Electronics',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    group: 'electronics',
  },
  {
    value: 'Electrical',
    label: 'Electrical Items',
    shortLabel: 'Electrical',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-200',
    group: 'electronics',
  },
  {
    value: 'Hardware',
    label: 'Hardware & Tools',
    shortLabel: 'Hardware',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
    group: 'goods',
  },
  {
    value: 'Software',
    label: 'Software / License / Digital',
    shortLabel: 'Software',
    defaultUnit: 'license',
    defaultTrackStock: false,
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    group: 'service',
  },
  {
    value: 'Medicine',
    label: 'Medicine & Pharmaceuticals',
    shortLabel: 'Medicine',
    defaultUnit: 'strip',
    defaultTrackStock: true,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    group: 'medical',
  },
  {
    value: 'Surgical',
    label: 'Surgical & Medical Supplies',
    shortLabel: 'Surgical',
    defaultUnit: 'box',
    defaultTrackStock: true,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    group: 'medical',
  },
  {
    value: 'Consumable',
    label: 'Consumable',
    shortLabel: 'Consumable',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    group: 'raw',
  },
  {
    value: 'FinishedGood',
    label: 'Finished Good',
    shortLabel: 'Finished',
    defaultUnit: 'pcs',
    defaultTrackStock: true,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    group: 'goods',
  },
  {
    value: 'RawMaterial',
    label: 'Raw Material',
    shortLabel: 'Raw Material',
    defaultUnit: 'kg',
    defaultTrackStock: true,
    badgeClass: 'bg-lime-50 text-lime-800 border-lime-200',
    group: 'raw',
  },
];

export const UNIVERSAL_UNITS: string[] = [
  'pcs',
  'no.',
  'service',
  'job',
  'hr',
  'set',
  'pair',
  'unit',
  'kit',
  'box',
  'pkt',
  'strip',
  'tab',
  'cap',
  'bottle',
  'vial',
  'ampoule',
  'tube',
  'mtr',
  'ft',
  'roll',
  'coil',
  'sheet',
  'license',
  'month',
  'year',
  'visit',
  'session',
  'kg',
  'gram',
  'ltr',
  'ml',
  'bag',
  'tin',
  'bundle',
  'dozen',
  'piece',
];

export interface IndustryPreset {
  id: string;
  label: string;
  defaultItemType: ProductType;
  defaultUnit: string;
  defaultGst: number;
  sampleHsn: string;
  categories: string[];
}

export const INDUSTRY_PRESETS: IndustryPreset[] = [
  {
    id: 'automobile',
    label: 'Automobile Service & Spares',
    defaultItemType: 'Automobile',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8708',
    categories: ['Engine Parts', 'Brake & Clutch', 'Filters & Oils', 'Auto Electrical', 'Tyres & Battery', 'Auto Service / Labour', 'Wheel Alignment'],
  },
  {
    id: 'computer',
    label: 'Computer Service & Spares',
    defaultItemType: 'Computer',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8473',
    categories: ['RAM & Storage', 'Motherboard & CPU', 'Laptop Spare Parts', 'SMPS & Power', 'Peripherals', 'OS / Software Service', 'Computer Repair'],
  },
  {
    id: 'amplifier_audio',
    label: 'Amplifiers, Speakers & Audio',
    defaultItemType: 'Audio',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8518',
    categories: ['Amplifiers', 'PA & DJ Speakers', 'Woofers & Tweeters', 'Mixers & Mics', 'Audio Spare Parts', 'Speaker Recone', 'Amplifier Repair'],
  },
  {
    id: 'electronics',
    label: 'Electronics & Components',
    defaultItemType: 'Electronics',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8542',
    categories: ['Transistors & ICs', 'Capacitors & Resistors', 'PCBs & Modules', 'Power Adapters', 'Transformers', 'Soldering & Repair'],
  },
  {
    id: 'electrical',
    label: 'Electrical Items',
    defaultItemType: 'Electrical',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8536',
    categories: ['Switches & Sockets', 'MCB & Distribution', 'Wires & Cables', 'LED Lighting', 'Fans & Motors', 'Electrical Installation'],
  },
  {
    id: 'hardware',
    label: 'Hardware & Tools',
    defaultItemType: 'Hardware',
    defaultUnit: 'pcs',
    defaultGst: 18,
    sampleHsn: '8205',
    categories: ['Fasteners & Bolts', 'Hand & Power Tools', 'Bearings & Seals', 'Plumbing & Fittings', 'Adhesives & Tapes', 'Paints & Building'],
  },
  {
    id: 'software',
    label: 'Software & Digital Services',
    defaultItemType: 'Software',
    defaultUnit: 'license',
    defaultGst: 18,
    sampleHsn: '9983',
    categories: ['Software License', 'Antivirus & Security', 'Cloud & Hosting', 'AMC / Support', 'Custom Development', 'Setup & Training'],
  },
  {
    id: 'medicine',
    label: 'Medicine & Pharmaceuticals',
    defaultItemType: 'Medicine',
    defaultUnit: 'strip',
    defaultGst: 12,
    sampleHsn: '3004',
    categories: ['Tablets & Capsules', 'Syrups & Drops', 'Injections & IV', 'Ointments & Gels', 'OTC & Wellness', 'Generic Pharma'],
  },
  {
    id: 'surgical',
    label: 'Surgical & Medical Supplies',
    defaultItemType: 'Surgical',
    defaultUnit: 'box',
    defaultGst: 12,
    sampleHsn: '9018',
    categories: ['Surgical Instruments', 'Gloves & PPE', 'Syringes & Needles', 'Bandages & Gauze', 'Sutures & Catheters', 'Diagnostics', 'Surgery Consumables'],
  },
  {
    id: 'food_retail',
    label: 'Food, Grocery & General',
    defaultItemType: 'FinishedGood',
    defaultUnit: 'kg',
    defaultGst: 5,
    sampleHsn: '0910',
    categories: ['Spices & Masalas', 'Food Products', 'Groceries', 'Beverages', 'Raw Materials', 'Packaging'],
  },
];

export const ALL_SUGGESTED_CATEGORIES: string[] = Array.from(
  new Set(INDUSTRY_PRESETS.flatMap((p) => p.categories))
);

export const getItemTypeMeta = (productType?: string): ItemTypeMeta => {
  return ITEM_TYPES.find((t) => t.value === productType) || ITEM_TYPES[0];
};

export const isNonStockItemType = (productType?: string): boolean => {
  return productType === 'Service' || productType === 'Software';
};

export const shouldTrackStock = (product?: Pick<Product, 'productType' | 'trackStock'> | null): boolean => {
  if (!product) return false;
  if (typeof product.trackStock === 'boolean') return product.trackStock;
  return !isNonStockItemType(product.productType);
};
