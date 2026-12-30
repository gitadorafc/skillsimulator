// 管理画面のジャケット画像の登録・変更。
import { $ } from '../../utils/dom.js';
import { fetchJacketManifest, normalizeJacketTitle } from '../../utils/jacket-manifest.js';
import { supabase } from '../../supabase.js';
import { loadAdminSongs } from './song-master.js';

let editingJacketTitle = '';
let jacketPreviewObjectUrl = null;
let jacketPreviewCandidates = [];
let jacketPreviewIndex = 0;
let jacketManifestPromise = null;
let jacketModalSequence = 0;

function getJacketManifest() {
  jacketManifestPromise ??= fetchJacketManifest().catch(error => {
    jacketManifestPromise = null;
    console.warn('[admin jackets] manifest:', error);
    return null;
  });
  return jacketManifestPromise;
}

function disposeJacketPreviewObjectUrl() {
  if (jacketPreviewObjectUrl) URL.revokeObjectURL(jacketPreviewObjectUrl);
  jacketPreviewObjectUrl = null;
}

function setJacketPreviewCandidates(urls) {
  jacketPreviewCandidates = [...new Set(urls.filter(Boolean))];
  jacketPreviewIndex = 0;
  const preview = $('adminJacketPreview');
  preview.style.display = jacketPreviewCandidates.length ? 'block' : 'none';
  if (jacketPreviewCandidates.length) preview.src = jacketPreviewCandidates[0];
  else preview.removeAttribute('src');
}

export async function openAdminJacket(row) {
  if (!row) return;
  const sequence = ++jacketModalSequence;
  editingJacketTitle = row.title;
  $('adminJacketTitle').textContent = row.title;
  $('adminJacketFile').value = '';
  $('adminJacketError').textContent = '';
  disposeJacketPreviewObjectUrl();
  const path = row.jacket_storage_path;
  const storageUrl = path ? supabase.storage.from('song-jackets').getPublicUrl(path).data.publicUrl : '';
  // 以前URLで登録した画像。新しくは登録できないが、画像ファイルがない曲では今も使っている。
  const legacyUrl = row.jacket_image_url || '';
  // A manually uploaded image should win over the old Pages image.
  setJacketPreviewCandidates([storageUrl, legacyUrl]);
  $('adminJacketMask').style.display = 'flex';
  const manifest = await getJacketManifest();
  if (sequence !== jacketModalSequence || editingJacketTitle !== row.title || $('adminJacketFile').files?.length) return;
  const pagesUrl = manifest?.get(normalizeJacketTitle(row.title)) || '';
  setJacketPreviewCandidates([storageUrl, pagesUrl, legacyUrl]);
}

function closeAdminJacket() {
  ++jacketModalSequence;
  $('adminJacketMask').style.display = 'none';
  editingJacketTitle = '';
  disposeJacketPreviewObjectUrl();
  setJacketPreviewCandidates([]);
}

async function toWebpJacket(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = 256;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('画像変換を開始できません。');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .82));
    if (!blob || blob.type !== 'image/webp') throw new Error('WebP変換に失敗しました。');
    return blob;
  } finally { bitmap.close(); }
}

export function checkJacketFile(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
    throw new Error('JPEG/PNG/WebPの画像を1MB以内で指定してください。');
  }
}

// file が null なら登録済みの画像を消す。
export async function saveJacket(title, file) {
  let storagePath = null;
  if (file) {
    const converted = await toWebpJacket(file);
    storagePath = `master/${crypto.randomUUID()}.webp`;
    const uploaded = await supabase.storage.from('song-jackets')
      .upload(storagePath, converted, { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
    if (uploaded.error) throw uploaded.error;
  }
  const { error } = await supabase.rpc('admin_save_song_jacket', {
    p_title: title,
    p_image_url: null,
    p_storage_path: storagePath,
    p_clear: !file
  });
  if (error) throw error;
}

async function persistAdminJacket(clear = false) {
  const save = $('adminJacketSave');
  const clearButton = $('adminJacketClear');
  const title = editingJacketTitle;
  if (!title) return;
  const file = clear ? null : $('adminJacketFile').files?.[0];
  try {
    if (!clear && !file) throw new Error('画像ファイルを選んでください。');
    if (file) checkJacketFile(file);
  } catch (error) {
    $('adminJacketError').textContent = error.message;
    return;
  }
  save.disabled = true;
  clearButton.disabled = true;
  $('adminJacketError').textContent = '保存中...';
  try {
    await saveJacket(title, file);
    closeAdminJacket();
    await loadAdminSongs({ quiet: true });
  } catch (e) {
    $('adminJacketError').textContent = '保存失敗: ' + (e.message || e);
  } finally {
    save.disabled = false;
    clearButton.disabled = false;
  }
}

export function bindAdminJacketsEvents() {
  $('adminJacketPreview')?.addEventListener('load', () => {
    if ($('adminJacketError').textContent === 'プレビュー画像を読み込めません。') $('adminJacketError').textContent = '';
  });
  $('adminJacketPreview')?.addEventListener('error', () => {
    if (++jacketPreviewIndex < jacketPreviewCandidates.length) {
      $('adminJacketPreview').src = jacketPreviewCandidates[jacketPreviewIndex];
    } else {
      $('adminJacketPreview').style.display = 'none';
      $('adminJacketPreview').removeAttribute('src');
      $('adminJacketError').textContent = 'プレビュー画像を読み込めません。';
    }
  });
  $('adminJacketFile')?.addEventListener('change', event => {
    const file = event.target.files?.[0];
    disposeJacketPreviewObjectUrl();
    $('adminJacketError').textContent = '';
    if (file && ['image/jpeg','image/png','image/webp'].includes(file.type)) {
      jacketPreviewObjectUrl = URL.createObjectURL(file);
      setJacketPreviewCandidates([jacketPreviewObjectUrl]);
    } else setJacketPreviewCandidates([]);
  });
  $('adminJacketCancel')?.addEventListener('click', closeAdminJacket);
  $('adminJacketSave')?.addEventListener('click', () => persistAdminJacket(false));
  $('adminJacketClear')?.addEventListener('click', () => persistAdminJacket(true));
  $('adminJacketMask')?.addEventListener('click', e => {if(e.target === $('adminJacketMask'))closeAdminJacket()});
}
