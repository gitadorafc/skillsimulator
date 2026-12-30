// スキル対象曲ランキング画面。
import { $ } from '../../utils/dom.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import { getPartColorClass } from '../../card-renderer.js';
import {
  renderSkillRankingRangeOptions, renderSkillRankingRows, sortSkillRankingRows
} from '../../ranking-renderer.js';
import { supabase } from '../../supabase.js';
import { totals } from '../skill/skill-view.js';

const skillRankingState = {
  rows: [],
  category: 'HOT',
  sort: 'percentage',
  loading: false
};

function buildSkillRankingRangeOptions() {
  const minSelect = $('skillRankingMin');
  const maxSelect = $('skillRankingMax');
  if (!minSelect || !maxSelect || minSelect.options.length || maxSelect.options.length) return;

  minSelect.innerHTML = renderSkillRankingRangeOptions('min');
  maxSelect.innerHTML = renderSkillRankingRangeOptions('max');
}

function setDefaultSkillRankingRange() {
  buildSkillRankingRangeOptions();
  const ownTotal = Math.max(0, Math.min(10000, Number(totals().total) || 0));
  const lower = Math.min(9900, Math.floor(ownTotal / 100) * 100);
  $('skillRankingMin').value = String(lower);
  $('skillRankingMax').value = String(lower + 100);
}

function keepSkillRankingRangeValid(changedSide) {
  let lower = Number($('skillRankingMin').value);
  let upper = Number($('skillRankingMax').value);

  if (upper - lower < 100) {
    if (changedSide === 'min') {
      upper = Math.min(10000, lower + 100);
      if (upper - lower < 100) lower = upper - 100;
    } else {
      lower = Math.max(0, upper - 100);
      if (upper - lower < 100) upper = lower + 100;
    }
  }

  $('skillRankingMin').value = String(lower);
  $('skillRankingMax').value = String(upper);
}

function scrollSkillRankingToTop() {
  const body = document.querySelector('.skill-ranking-body');
  if (!body) return;
  body.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

function renderSkillTargetRanking() {
  const list = $('skillRankingList');
  if (!list) return;

  const rows = sortSkillRankingRows(
    skillRankingState.rows.filter(row => row.category === skillRankingState.category),
    skillRankingState.sort
  );
  document.querySelectorAll('.skill-ranking-tab').forEach(button => {
    const category = button.dataset.rankingCategory;
    button.classList.toggle('active', category === skillRankingState.category);
    button.textContent = category;
  });

  if (skillRankingState.loading) {
    list.innerHTML = '<div class="skill-ranking-empty">集計中...</div>';
    return;
  }
  if (!rows.length) {
    list.innerHTML = '<div class="skill-ranking-empty">このスキル帯に表示できるデータがありません。</div>';
    return;
  }

  list.innerHTML = renderSkillRankingRows(rows, getPartColorClass);
}

async function loadSkillTargetRanking() {
  if (skillRankingState.loading) return;
  keepSkillRankingRangeValid('min');
  scrollSkillRankingToTop();

  const lower = Number($('skillRankingMin').value);
  const upper = Number($('skillRankingMax').value);
  const button = $('btnLoadSkillRanking');
  const status = $('skillRankingStatus');

  skillRankingState.loading = true;
  skillRankingState.rows = [];
  button.disabled = true;
  button.textContent = '集計中...';
  status.className = 'skill-ranking-status';
  status.textContent = `${lower}～${upper} を集計しています。`;
  renderSkillTargetRanking();

  try {
    const { data, error } = await supabase.rpc('get_skill_target_rankings', {
      p_instrument: activeInstrument,
      p_version_id: activeVersionId,
      p_min_skill: lower,
      p_max_skill: upper
    });
    if (error) throw error;

    skillRankingState.rows = (data || []).map(row => ({
      ...row,
      level: Number(row.level),
      inclusion_percentage: Number(row.inclusion_percentage),
      target_user_count: Number(row.target_user_count),
      eligible_user_count: Number(row.eligible_user_count),
      average_skill: Number(row.average_skill),
      my_skill: row.my_skill == null ? null : Number(row.my_skill),
      comparison: row.comparison == null ? null : Number(row.comparison)
    }));

    const eligibleCount = skillRankingState.rows.length
      ? Number(skillRankingState.rows[0].eligible_user_count)
      : 0;
    status.textContent = `対象ユーザー ${eligibleCount}人`;
  } catch (error) {
    console.error('skill target ranking load failed:', error);
    const missingFunction = /get_skill_target_rankings|schema cache|PGRST202/i.test(String(error?.message || ''));
    status.className = 'skill-ranking-status error';
    status.textContent = missingFunction
      ? 'Supabaseで v28_theoretical_max_account.sql を実行してください。'
      : `集計に失敗しました：${error?.message || '不明なエラー'}`;
  } finally {
    skillRankingState.loading = false;
    button.disabled = false;
    button.textContent = '表示';
    renderSkillTargetRanking();
  }
}

async function openSkillTargetRanking() {
  closeMenu();
  skillRankingState.category = 'HOT';
  skillRankingState.sort = 'percentage';
  $('skillRankingSort').value = 'percentage';
  $('skillRankingContext').textContent = `${activeVersion?.name || '現在のVERSION'} / ${activeInstrument}`;
  setDefaultSkillRankingRange();
  $('skillRankingMask').style.display = 'flex';
  scrollSkillRankingToTop();
  await loadSkillTargetRanking();
}

export function closeSkillTargetRanking(returnToMenu = false) {
  $('skillRankingMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

export function bindSkillTargetRankingEvents() {
  $('btnMenuSkillRanking').addEventListener('click', openSkillTargetRanking);
  $('btnCloseSkillRanking').addEventListener('click', () => closeSkillTargetRanking(true));
  $('skillRankingMask').addEventListener('click', e => {
    if (e.target === $('skillRankingMask')) closeSkillTargetRanking();
  });
  $('skillRankingMin').addEventListener('change', () => {
    keepSkillRankingRangeValid('min');
    scrollSkillRankingToTop();
  });
  $('skillRankingMax').addEventListener('change', () => {
    keepSkillRankingRangeValid('max');
    scrollSkillRankingToTop();
  });
  $('btnLoadSkillRanking').addEventListener('click', loadSkillTargetRanking);
  $('skillRankingSort').addEventListener('change', event => {
    skillRankingState.sort = event.target.value;
    scrollSkillRankingToTop();
    renderSkillTargetRanking();
  });
  document.querySelectorAll('.skill-ranking-tab').forEach(button => {
    button.addEventListener('click', () => {
      skillRankingState.category = button.dataset.rankingCategory;
      scrollSkillRankingToTop();
      renderSkillTargetRanking();
    });
  });
}
