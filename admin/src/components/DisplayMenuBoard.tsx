// Интерактивная доска меню столовой для веб-вьюера (/display).
// Контракт: kiosk/docs/FEATURE-widgets-menu.md (§1 menu, §3 API, §4 интерактив).
// Данные: GET /api/display/menu-items (роль display/admin),query category — опц.

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { MenuSlotContent, MenuItem } from '../types';

const PRICE_FORMATTER = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPrice(value: unknown): string {
  const num = Number(value ?? 0);
  return `${PRICE_FORMATTER.format(Number.isFinite(num) ? num : 0)} ₽`;
}

interface CategoryGroup {
  category: string;
  items: MenuItem[];
}

// Группировка блюд по категориям с сохранением порядка категорий и
// сортировкой блюд внутри группы по position, затем по названию.
function groupByCategory(items: MenuItem[]): CategoryGroup[] {
  const groups: CategoryGroup[] = [];
  const index = new Map<string, CategoryGroup>();
  for (const item of items) {
    let group = index.get(item.category);
    if (!group) {
      group = { category: item.category, items: [] };
      index.set(item.category, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  for (const group of groups) {
    group.items.sort(
      (a, b) =>
        (a.position ?? 0) - (b.position ?? 0) ||
        a.name.localeCompare(b.name, 'ru-RU'),
    );
  }
  // Пустые категории не показываем (группа без блюд сюда не попадёт,
  // но на всякий случай фильтруем).
  return groups.filter((g) => g.items.length > 0);
}

export function MenuBoard({
  content,
  onRefresh,
}: {
  content: MenuSlotContent;
  onRefresh?: () => void;
}) {
  const categoryFilter =
    typeof content.category === 'string' && content.category.trim()
      ? content.category
      : null;
  const showImages = content.show_images !== false;
  const columns =
    typeof content.columns === 'number' && content.columns >= 1
      ? Math.floor(content.columns)
      : 2;

  // Загрузка блюд: один запрос на слот; при content.category бэкенд
  // фильтрует по query, иначе приходим весь список.
  const itemsQuery = useQuery({
    queryKey: ['display', 'menu-items', categoryFilter],
    queryFn: async () =>
      (
        await api.get<MenuItem[]>('/display/menu-items', {
          params: categoryFilter ? { category: categoryFilter } : undefined,
        })
      ).data,
    // Данные кешируются на время сессии вьюера (§4): без polling,
    // обновление — по кнопке «Обновить» или при смене фильтра.
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<MenuItem | null>(null);

  const groups = useMemo(
    () => groupByCategory(itemsQuery.data ?? []),
    [itemsQuery.data],
  );

  // При content.category показываем только эту категорию (без чипов);
  // иначе — все категории, активную выбирает пользователь.
  const visibleGroups = useMemo(() => {
    if (categoryFilter) {
      return groups.filter((g) => g.category === categoryFilter);
    }
    if (
      activeCategory &&
      groups.some((g) => g.category === activeCategory)
    ) {
      return groups.filter((g) => g.category === activeCategory);
    }
    return groups;
  }, [groups, categoryFilter, activeCategory]);

  const handleManualRefresh = () => {
    itemsQuery.refetch().finally(() => onRefresh?.());
  };

  const gridStyle = { gridTemplateColumns: `repeat(${columns}, 1fr)` };

  return (
    <div className="menu-board">
      {itemsQuery.isLoading && (
        <div className="menu-board-status">Загрузка меню…</div>
      )}
      {itemsQuery.error && !itemsQuery.isLoading && (
        <div className="menu-board-status menu-board-status-error">
          Не удалось загрузить меню.
          <button
            type="button"
            className="menu-board-retry"
            onClick={() => itemsQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}
      {!itemsQuery.isLoading && !itemsQuery.error && groups.length === 0 && (
        <div className="menu-board-status">Блюд пока нет</div>
      )}

      {!itemsQuery.isLoading && !itemsQuery.error && groups.length > 0 && (
        <>
          {!categoryFilter && groups.length > 1 && (
            <div className="menu-category-chips">
              {groups.map((g) => {
                const isActive = activeCategory === g.category;
                return (
                  <button
                    type="button"
                    key={g.category}
                    className={
                      isActive
                        ? 'menu-category-chip menu-category-chip-active'
                        : 'menu-category-chip'
                    }
                    // Повторный клик по активной категории — сброс на «все».
                    onClick={() =>
                      setActiveCategory((prev) =>
                        prev === g.category ? null : g.category,
                      )
                    }
                  >
                    {g.category}
                  </button>
                );
              })}
            </div>
          )}

          <div className="menu-board-scroll">
            {visibleGroups.map((group) => (
              <section className="menu-category-section" key={group.category}>
                <h3 className="menu-category-title">{group.category}</h3>
                <div className="menu-card-grid" style={gridStyle}>
                  {group.items.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={
                        item.is_available
                          ? 'menu-card'
                          : 'menu-card menu-card--unavailable'
                      }
                      onClick={() => setDetailItem(item)}
                    >
                      {showImages && item.image_url && (
                        <img
                          className="menu-card-image"
                          src={item.image_url}
                          alt=""
                          loading="lazy"
                        />
                      )}
                      <div className="menu-card-body">
                        <div className="menu-card-name">
                          {item.name}
                          {!item.is_available && (
                            <span className="menu-card-badge">
                              Нет в наличии
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <div className="menu-card-description">
                            {item.description}
                          </div>
                        )}
                        {item.show_price !== false && (
                          <div className="menu-card-price">
                            {formatPrice(item.price)}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <button
            type="button"
            className="menu-board-refresh"
            title="Обновить меню"
            onClick={handleManualRefresh}
          >
            ⟳ Обновить
          </button>
        </>
      )}

      {detailItem && (
        <div
          className="menu-detail-overlay"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="menu-detail"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="menu-detail-close"
              aria-label="Закрыть"
              onClick={() => setDetailItem(null)}
            >
              ✕
            </button>
            {showImages && detailItem.image_url && (
              <img
                className="menu-detail-image"
                src={detailItem.image_url}
                alt=""
              />
            )}
            <div className="menu-detail-category">
              {detailItem.category}
            </div>
            <div className="menu-detail-name">{detailItem.name}</div>
            {detailItem.description && (
              <div className="menu-detail-description">
                {detailItem.description}
              </div>
            )}
            <div className="menu-detail-price">
              {formatPrice(detailItem.price)}
            </div>
            {!detailItem.is_available && (
              <div className="menu-detail-badge">Нет в наличии</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}