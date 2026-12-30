// 初回チュートリアルの組み込み。
import { $ } from '../../utils/dom.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { switchTab } from '../../core/tabs.js';
import { supabase } from '../../supabase.js';
import { createTutorialController } from '../../tutorial.js';

export const tutorialController = createTutorialController({
  openMenu,
  closeMenu,
  switchTab,
  getCompleted: getMyTutorialCompleted,
  markCompleted: markMyTutorialCompleted,
  onError: (...args) => console.warn(...args)
});

async function getMyTutorialCompleted() {
  const { data, error } = await supabase.rpc('get_my_tutorial_status');
  if (error) throw error;
  return Boolean(data);
}

async function markMyTutorialCompleted() {
  const { error } = await supabase.rpc('complete_my_tutorial');
  if (error) throw error;
}

export function bindTutorialEvents() {
  $('btnMenuTutorial').addEventListener('click', () => {
    closeMenu();
    void tutorialController.start({ force: true });
  });
}
