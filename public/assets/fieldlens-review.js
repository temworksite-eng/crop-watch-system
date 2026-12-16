// This vocabulary is shared by both clients and the API. Only a technician assigns a sign.
export const signs = {
  spots: 'Leaf marks',
  holes: 'Holes',
  yellow: 'Yellowing',
  wilt: 'Drooping',
  mixed: 'Inconclusive or mixed',
};

export const photoRequest = 'Please send another clear photo of the same plant from a different angle. Keep the affected area in view and describe what changed.';

export function defaultViews(views) {
  if (!views.length) return [];
  const first = views[0].ref;
  // The case endpoint orders farmer replies newest first, after the original photos.
  const next = views.find(item => item.reply && item.ref !== first) || views[1];
  return next ? [first, next.ref] : [first];
}
