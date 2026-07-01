type CategoryStyle = { color: string; bg: string; text: string; icon: string };

const CATEGORY_STYLES: { [key: string]: CategoryStyle } = {
  vegetables: { color: '#1D9E75', bg: '#EAF3DE', text: '#27500A', icon: 'leaf' },
  fruits: { color: '#D85A30', bg: '#FAECE7', text: '#712B13', icon: 'nutrition' },
  food: { color: '#BA7517', bg: '#FAEEDA', text: '#633806', icon: 'restaurant' },
  chai: { color: '#7F77DD', bg: '#EEEDFE', text: '#26215C', icon: 'cafe' },
  other: { color: '#888780', bg: '#F1EFE8', text: '#2C2C2A', icon: 'storefront' },
};

export function getCategoryStyle(category: string): CategoryStyle {
  const key = (category || '').toLowerCase();
  return CATEGORY_STYLES[key] || CATEGORY_STYLES.other;
}