import { store } from '../store.js';
import { icon, photoImg, hydratePhotos, toast, confirmDialog, go, emptyState } from '../ui.js';
import { esc, localIso } from '../util.js';
import { newRecipe } from '../actions.js';
import { resizeImage } from '../image.js';

export async function recipeEditView([id]) {
  const isNew = !id;
  const r = isNew ? newRecipe() : await store.recipe(id);
  if (!r) return { html: emptyState('book', 'Recipe not found'), tab: 'recipes', live: false };
  let newPhoto = null;

  const html = `
  <header class="top">
    <a class="icon-btn" href="${isNew ? '#/recipes' : `#/recipe/${esc(r.id)}`}" aria-label="Cancel">${icon('x', 24)}</a>
    <h1 class="h-sm">${isNew ? 'New recipe' : 'Edit recipe'}</h1>
    <button class="btn primary sm" form="rform" type="submit">Save</button>
  </header>
  <form id="rform" class="stack form-page">
    <label class="photo-pick">
      <span class="photo-pick-img" data-preview>${r.image ? photoImg(r.image) : r.imageUrl ? `<img src="${esc(r.imageUrl)}" referrerpolicy="no-referrer" alt="">` : ''}</span>
      <span class="photo-pick-label">${icon('camera', 20)} ${r.image || r.imageUrl ? 'Change photo' : 'Add photo'}</span>
      <input type="file" accept="image/*" name="photo" hidden>
    </label>
    <label class="field"><span>Title</span><input name="title" required value="${esc(r.title)}" placeholder="e.g. Lentil walnut tacos"></label>
    <label class="field"><span>Description</span><textarea name="description" rows="2">${esc(r.description)}</textarea></label>
    <div class="row gap">
      <label class="field grow"><span>Servings</span><input name="servings" type="number" inputmode="decimal" step="any" min="0" value="${r.servings ?? ''}"></label>
      <label class="field grow"><span>Prep (min)</span><input name="prepMin" type="number" inputmode="numeric" min="0" value="${r.prepMin ?? ''}"></label>
      <label class="field grow"><span>Cook (min)</span><input name="cookMin" type="number" inputmode="numeric" min="0" value="${r.cookMin ?? ''}"></label>
    </div>
    <label class="field"><span>Ingredients <small>one per line · start a line with # for a heading</small></span>
      <textarea name="ingredients" rows="9" placeholder="1 cup rolled oats&#10;2 tbsp ground flax">${esc((r.ingredients || []).join('\n'))}</textarea></label>
    <label class="field"><span>Steps <small>one per line</small></span>
      <textarea name="steps" rows="9">${esc((r.steps || []).join('\n'))}</textarea></label>
    <label class="field"><span>Tags <small>comma separated</small></span><input name="tags" value="${esc((r.tags || []).join(', '))}" placeholder="breakfast, vegetarian"></label>
    <label class="field"><span>Notes</span><textarea name="notes" rows="3">${esc(r.notes)}</textarea></label>
    <label class="field"><span>Source link</span><input name="sourceUrl" type="url" value="${esc(r.sourceUrl)}" placeholder="https://"></label>
    <button class="btn primary xl" type="submit">${icon('check')} Save recipe</button>
    ${isNew ? '' : `<button class="btn danger-ghost" type="button" data-del>${icon('trash', 18)} Delete recipe</button>`}
  </form>`;

  return {
    html,
    tab: 'recipes',
    live: false,
    mount(el) {
      hydratePhotos(el);
      const form = el.querySelector('form');
      form.photo.addEventListener('change', async () => {
        const f = form.photo.files[0];
        if (!f) return;
        newPhoto = await resizeImage(f);
        el.querySelector('[data-preview]').innerHTML = `<img src="${URL.createObjectURL(newPhoto)}" alt="">`;
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const lines = (s) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const num = (v) => (v === '' ? null : Number(v));
        const data = {
          title: form.title.value.trim(),
          description: form.description.value.trim(),
          servings: num(form.servings.value),
          prepMin: num(form.prepMin.value),
          cookMin: num(form.cookMin.value),
          ingredients: lines(form.ingredients.value),
          steps: lines(form.steps.value),
          tags: form.tags.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
          notes: form.notes.value.trim(),
          sourceUrl: form.sourceUrl.value.trim(),
          updatedAt: localIso(),
        };
        if (data.prepMin != null || data.cookMin != null) data.totalMin = (data.prepMin || 0) + (data.cookMin || 0) || null;
        const photos = {};
        if (newPhoto) {
          data.image = `recipes/photos/${r.id}-${Date.now().toString(36)}.jpg`;
          photos[data.image] = newPhoto;
          data.imageArt = false; // the user's own photo wins over a drawn picture
          data.imageUrl = null;
        }
        const changedFood = JSON.stringify(data.ingredients) !== JSON.stringify(r.ingredients || []) || data.servings !== r.servings;
        if (isNew) {
          await store.enqueue('recipe.put', { recipe: { ...r, ...data, nutrition: { status: 'pending' } } }, photos);
        } else {
          if (changedFood && r.nutrition?.status === 'analyzed') data.nutrition = { status: 'pending', previous: r.nutrition };
          if (changedFood && r.suggestion?.status === 'open') data.suggestion = null; // fresh suggestions for the new version
          if (r.import?.status === 'failed' && data.ingredients.length) data.import = { ...r.import, status: 'manual' };
          await store.enqueue('recipe.update', { id: r.id, patch: data, removeImage: newPhoto ? r.image : null }, photos);
        }
        toast(changedFood && r.nutrition?.status === 'analyzed' ? 'Saved · nutrition will be re-checked' : 'Recipe saved');
        go(`#/recipe/${r.id}`);
      });
      el.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (await confirmDialog({ title: `Delete “${r.title || 'this recipe'}”?`, message: 'This can’t be undone from the app.' })) {
          await store.enqueue('recipe.delete', { id: r.id, image: r.image });
          toast('Recipe deleted');
          go('#/recipes');
        }
      });
    },
  };
}
