// Creative Project Gallery — IndexedDB backed, folders, favorites, grid/list views
import { esc } from './utils.js';
import { formatDate, relativeTime } from './storage.js';
import { getPresetById } from './presets.js';

export function renderProjectsPage(state) {
  const { projects, projectFilter, projectQuery, projectSort, projectView, projectFolder, folders } = state;

  let list = [...projects];
  if (projectFilter === 'Favorites') {
    list = list.filter((p) => p.favorite);
  } else if (projectFilter && projectFilter !== 'All') {
    list = list.filter((p) => (p.type || '').toLowerCase() === projectFilter.toLowerCase());
  }
  if (projectFolder && projectFolder !== 'All Folders') {
    list = list.filter((p) => (p.folder || '') === projectFolder);
  }
  if (projectQuery) {
    const q = projectQuery.toLowerCase();
    list = list.filter((p) => (p.name || '').toLowerCase().includes(q) || (p.status || '').toLowerCase().includes(q) || (p.folder || '').toLowerCase().includes(q));
  }
  if (projectSort === 'name') list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  else if (projectSort === 'created') list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  else list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const filterChips = ['All', 'Favorites', 'Motion', 'Director', 'Critique', 'Brand']
    .map((f) => `<button class="filter-chip ${projectFilter === f ? 'selected' : ''}" data-action="proj-filter" data-value="${f}">${f === 'Favorites' ? '★ Favorites' : f}</button>`)
    .join('');

  const folderChips = ['All Folders', ...(folders || [])]
    .map((fd) => `<button class="filter-chip ${projectFolder === fd ? 'selected' : ''}" data-action="proj-folder-filter" data-value="${esc(fd)}">${fd === 'All Folders' ? 'All folders' : '📁 ' + esc(fd)}</button>`)
    .join('');

  const body = list.length
    ? projectView === 'list'
      ? `<div class="project-list">${list.map((p) => renderRow(p)).join('')}</div>`
      : `<div class="project-grid">${list.map((p) => renderCard(p, folders || [])).join('')}</div>`
    : `<div class="empty-state">
        <div class="upload-glyph">✳</div>
        <strong>No projects match this view.</strong>
        <p>Create a new animation project or adjust your search, type, or folder filters.</p>
        <button class="btn btn-primary btn-small" data-action="upload">＋ Create new project</button>
      </div>`;

  return `
    <main class="app-shell">
      <div class="shell">
        <div class="page-head">
          <div>
            <span class="eyebrow">MOTIONQ / MY PROJECTS</span>
            <h1>Your creative <span class="gradient-text">gallery.</span></h1>
            <p>${projects.length} saved locally in ${state.storageMode === 'indexeddb' ? 'IndexedDB (high-capacity browser storage)' : 'browser storage'}. Originals remain intact.</p>
          </div>
          <div class="head-actions">
            <button class="btn btn-quiet btn-small" data-action="proj-new-folder">＋ New folder</button>
            <button class="btn btn-primary btn-small" data-action="upload">＋ New project</button>
          </div>
        </div>

        <div class="project-tools">
          <input class="text-input" id="search-projects" placeholder="⌕  Search projects…" value="${esc(projectQuery || '')}" />
          <select class="select" id="sort-projects" style="width:175px">
            <option value="recent" ${projectSort === 'recent' ? 'selected' : ''}>Recently modified</option>
            <option value="created" ${projectSort === 'created' ? 'selected' : ''}>Newest created</option>
            <option value="name" ${projectSort === 'name' ? 'selected' : ''}>Name A–Z</option>
          </select>
          <div class="btn-group">
            <button class="btn ${projectView === 'grid' ? 'btn-primary' : 'btn-quiet'} btn-xs" data-action="proj-view" data-value="grid">⊞ Grid</button>
            <button class="btn ${projectView === 'list' ? 'btn-primary' : 'btn-quiet'} btn-xs" data-action="proj-view" data-value="list">☰ List</button>
          </div>
        </div>

        <div class="filter-row" style="margin-bottom:8px">${filterChips}</div>
        <div class="filter-row" style="margin-top:0">${folderChips}</div>

        ${body}
      </div>
    </main>
  `;
}

function renderCard(p, folders) {
  const thumb = p.thumbnail || p.image;
  const preset = getPresetById(p.presetId);
  return `
    <article class="project-card">
      <div class="project-thumb" data-action="proj-open" data-value="${esc(p.id)}">
        ${thumb ? `<img src="${thumb}" alt="${esc(p.name)}" />` : `<div class="project-art" style="background:${preset.previewGradient}">MOTION<br>STUDY</div>`}
        <button class="fav-btn ${p.favorite ? 'active' : ''}" data-action="proj-fav" data-value="${esc(p.id)}" title="Toggle favourite">${p.favorite ? '★' : '☆'}</button>
        ${p.folder ? `<span class="preset-cat-tag">📁 ${esc(p.folder)}</span>` : ''}
      </div>
      <div class="project-info">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <h3 data-action="proj-open" data-value="${esc(p.id)}">${esc(p.name)}</h3>
          <span class="badge">${esc(p.type)}</span>
        </div>
        <div class="project-meta">
          <span>${esc(p.status)}</span>
          <span>${esc(relativeTime(p.updatedAt))}</span>
        </div>
        <div class="muted" style="font-size:10.5px">Created ${esc(formatDate(p.createdAt))}</div>
        <div class="project-actions">
          <button class="btn btn-primary btn-xs" data-action="proj-open" data-value="${esc(p.id)}">Open</button>
          <button class="btn btn-quiet btn-xs" data-action="proj-rename" data-value="${esc(p.id)}">Rename</button>
          <button class="btn btn-quiet btn-xs" data-action="proj-dup" data-value="${esc(p.id)}">Duplicate</button>
          <select class="select" data-proj-move="${esc(p.id)}" style="width:auto;padding:4px 8px;font-size:10.5px">
            <option value="">No folder</option>
            ${folders.map((fd) => `<option value="${esc(fd)}" ${p.folder === fd ? 'selected' : ''}>${esc(fd)}</option>`).join('')}
          </select>
          <button class="btn btn-danger btn-xs" data-action="proj-delete" data-value="${esc(p.id)}">Delete</button>
        </div>
      </div>
    </article>
  `;
}

function renderRow(p) {
  const thumb = p.thumbnail || p.image;
  return `
    <div class="project-row">
      <div class="project-row-thumb" data-action="proj-open" data-value="${esc(p.id)}" style="cursor:pointer">
        ${thumb ? `<img src="${thumb}" alt="" />` : `<span class="gradient-text" style="font-weight:700">MQ</span>`}
      </div>
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <strong data-action="proj-open" data-value="${esc(p.id)}" style="cursor:pointer">${esc(p.name)}</strong>
          <span class="badge">${esc(p.type)}</span>
          ${p.folder ? `<span class="badge badge-blue">📁 ${esc(p.folder)}</span>` : ''}
          ${p.favorite ? `<span style="color:#f59e0b">★</span>` : ''}
        </div>
        <div class="muted" style="font-size:11.5px;margin-top:3px">${esc(p.status)} · Modified ${esc(relativeTime(p.updatedAt))} · Created ${esc(formatDate(p.createdAt))}</div>
      </div>
      <div class="project-actions">
        <button class="btn btn-primary btn-xs" data-action="proj-open" data-value="${esc(p.id)}">Open</button>
        <button class="btn btn-quiet btn-xs" data-action="proj-fav" data-value="${esc(p.id)}">${p.favorite ? '★' : '☆'}</button>
        <button class="btn btn-quiet btn-xs" data-action="proj-dup" data-value="${esc(p.id)}">Duplicate</button>
        <button class="btn btn-danger btn-xs" data-action="proj-delete" data-value="${esc(p.id)}">Delete</button>
      </div>
    </div>
  `;
}
