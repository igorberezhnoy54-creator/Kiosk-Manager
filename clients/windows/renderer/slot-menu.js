'use strict';

// Kiosk Manager — Windows client: интерактивное меню столовой (слот
// type=menu, v1.1.0). Паритет с админкой DisplayMenuBoard.tsx
// (FEATURE-widgets-menu.md §1, §4). Данные: GET /api/client/menu-items
// под kiosk-токеном (нативные клиенты не имеют сессии админки).
// Загружается ДО widgets.js/app.js; экспортирует window.KioskMenu.

window.KioskMenu = (function () {
  const PRICE_FORMATTER = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatPrice(value) {
    const num = Number(value || 0);
    return PRICE_FORMATTER.format(isFinite(num) ? num : 0) + ' ₽';
  }

  function resolveMediaUrl(rawUrl, apiBase) {
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    return (apiBase || '') + rawUrl;
  }

  // Группировка блюд по категориям с сохранением порядка категорий и
  // сортировкой блюд внутри группы по position, затем по названию.
  function groupByCategory(items) {
    const groups = [];
    const index = {};
    for (const item of items) {
      let group = index[item.category];
      if (!group) {
        group = { category: item.category, items: [] };
        index[item.category] = group;
        groups.push(group);
      }
      group.items.push(item);
    }
    for (const group of groups) {
      group.items.sort(
        (a, b) =>
          (a.position || 0) - (b.position || 0) ||
          String(a.name).localeCompare(String(b.name), 'ru-RU')
      );
    }
    return groups.filter((g) => g.items.length > 0);
  }

  function makeMenuElement(content, ctx) {
    const handlers = ctx || {};
    const categoryFilter =
      typeof content.category === 'string' && content.category.trim()
        ? content.category.trim()
        : null;
    const showImages = content.show_images !== false;
    const columns =
      typeof content.columns === 'number' && content.columns >= 1
        ? Math.floor(content.columns)
        : 2;

    const wrap = document.createElement('div');
    wrap.className = 'menu-board';
    let itemsCache = [];
    let activeCategory = null;

    function setStatus(text, isError) {
      wrap.innerHTML = '';
      const st = document.createElement('div');
      st.className =
        'menu-board-status' + (isError ? ' menu-board-status-error' : '');
      st.textContent = text;
      wrap.appendChild(st);
      if (isError) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'menu-board-retry';
        retry.textContent = 'Повторить';
        retry.addEventListener('click', load);
        st.appendChild(retry);
      }
    }

    function makeCard(item) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className =
        'menu-card' + (item.is_available ? '' : ' menu-card--unavailable');
      if (showImages && item.image_url) {
        const img = document.createElement('img');
        img.className = 'menu-card-image';
        img.src = resolveMediaUrl(item.image_url, handlers.apiBase);
        img.alt = '';
        img.loading = 'lazy';
        card.appendChild(img);
      }
      const body = document.createElement('div');
      body.className = 'menu-card-body';
      const name = document.createElement('div');
      name.className = 'menu-card-name';
      name.textContent = String(item.name || '');
      if (!item.is_available) {
        const badge = document.createElement('span');
        badge.className = 'menu-card-badge';
        badge.textContent = 'Нет в наличии';
        name.appendChild(badge);
      }
      body.appendChild(name);
      if (item.description) {
        const desc = document.createElement('div');
        desc.className = 'menu-card-description';
        desc.textContent = String(item.description);
        body.appendChild(desc);
      }
      if (item.show_price !== false) {
        const price = document.createElement('div');
        price.className = 'menu-card-price';
        price.textContent = formatPrice(item.price);
        body.appendChild(price);
      }
      card.appendChild(body);
      card.addEventListener('click', () => showDetail(item));
      return card;
    }

    function showDetail(item) {
      const overlay = document.createElement('div');
      overlay.className = 'menu-detail-overlay';
      const detail = document.createElement('div');
      detail.className = 'menu-detail';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'menu-detail-close';
      close.setAttribute('aria-label', 'Закрыть');
      close.textContent = '✕';
      close.addEventListener('click', () => overlay.remove());
      detail.appendChild(close);
      if (showImages && item.image_url) {
        const img = document.createElement('img');
        img.className = 'menu-detail-image';
        img.src = resolveMediaUrl(item.image_url, handlers.apiBase);
        img.alt = '';
        detail.appendChild(img);
      }
      const cat = document.createElement('div');
      cat.className = 'menu-detail-category';
      cat.textContent = String(item.category || '');
      detail.appendChild(cat);
      const name = document.createElement('div');
      name.className = 'menu-detail-name';
      name.textContent = String(item.name || '');
      detail.appendChild(name);
      if (item.description) {
        const desc = document.createElement('div');
        desc.className = 'menu-detail-description';
        desc.textContent = String(item.description);
        detail.appendChild(desc);
      }
      const price = document.createElement('div');
      price.className = 'menu-detail-price';
      price.textContent = formatPrice(item.price);
      detail.appendChild(price);
      if (!item.is_available) {
        const badge = document.createElement('div');
        badge.className = 'menu-detail-badge';
        badge.textContent = 'Нет в наличии';
        detail.appendChild(badge);
      }
      overlay.appendChild(detail);
      overlay.addEventListener('click', () => overlay.remove());
      detail.addEventListener('click', (e) => e.stopPropagation());
      wrap.appendChild(overlay);
    }

    function render() {
      const groups = groupByCategory(itemsCache);
      wrap.innerHTML = '';
      if (groups.length === 0) {
        setStatus('Блюд пока нет', false);
        return;
      }
      // Чипы категорий — когда в слоте нет фильтра и категорий несколько;
      // повторный клик по активной — сброс на «все».
      if (!categoryFilter && groups.length > 1) {
        const chips = document.createElement('div');
        chips.className = 'menu-category-chips';
        for (const g of groups) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className =
            'menu-category-chip' +
            (activeCategory === g.category
              ? ' menu-category-chip-active'
              : '');
          chip.textContent = g.category;
          chip.addEventListener('click', () => {
            activeCategory = activeCategory === g.category ? null : g.category;
            render();
          });
          chips.appendChild(chip);
        }
        wrap.appendChild(chips);
      }
      const visible = categoryFilter
        ? groups.filter((g) => g.category === categoryFilter)
        : activeCategory && groups.some((g) => g.category === activeCategory)
          ? groups.filter((g) => g.category === activeCategory)
          : groups;
      const scroll = document.createElement('div');
      scroll.className = 'menu-board-scroll';
      for (const group of visible) {
        const section = document.createElement('section');
        section.className = 'menu-category-section';
        const title = document.createElement('h3');
        title.className = 'menu-category-title';
        title.textContent = group.category;
        section.appendChild(title);
        const grid = document.createElement('div');
        grid.className = 'menu-card-grid';
        grid.style.gridTemplateColumns = 'repeat(' + columns + ', 1fr)';
        for (const item of group.items) grid.appendChild(makeCard(item));
        section.appendChild(grid);
        scroll.appendChild(section);
      }
      wrap.appendChild(scroll);
      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.className = 'menu-board-refresh';
      refresh.title = 'Обновить меню';
      refresh.textContent = '⟳ Обновить';
      refresh.addEventListener('click', load);
      wrap.appendChild(refresh);
    }

    function load() {
      setStatus('Загрузка меню…', false);
      const token =
        typeof handlers.getToken === 'function' ? handlers.getToken() : '';
      if (!token || !window.api || typeof window.api.call !== 'function') {
        setStatus('Не удалось загрузить меню.', true);
        return;
      }
      const path =
        '/api/client/menu-items' +
        (categoryFilter
          ? '?category=' + encodeURIComponent(categoryFilter)
          : '');
      window.api
        .call(path, 'GET', null, token)
        .then((result) => {
          if (result && result.ok && Array.isArray(result.data)) {
            itemsCache = result.data;
            render();
          } else {
            setStatus('Не удалось загрузить меню.', true);
          }
        })
        .catch(() => setStatus('Не удалось загрузить меню.', true));
    }

    load();
    return wrap;
  }

  return { make: makeMenuElement };
})();
