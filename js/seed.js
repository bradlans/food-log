// Starting data (also written to the real data repo on setup).

export const SEED_FAVORITES = [
  {
    id: 'fav_morning-smoothie',
    name: 'Morning Smoothie',
    emoji: '🥤',
    description:
      'Freezer pack: 1/3 cup rolled oats, 1 tbsp chia, 1 tbsp ground flax, 2 tbsp walnuts, 1 cup frozen mixed berries, 1/2 banana, 1 cup spinach, 1/2 tsp cinnamon. Added fresh: 1 cup unsweetened soy milk, 1/2 cup nonfat Greek yogurt.',
    nutrition: { kcal: 575, satFat: 2.6, fiber: 17, solubleFiber: 5, protein: 30, sugar: 23 },
    image: null,
  },
];

export const SEED_CONFIG = {
  goals: { satFatMax: 15, fiberMin: 30, solubleFiberMin: 10, kcal: null, protein: null, focus: ['satFat', 'fiber'] },
};
