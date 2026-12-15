// Widget types whose children live on the canvas (childWidgetIds) and are
// edited in the group editor: groups, flip views and collection templates.
// Pure: no `@/` imports, so stores, canvases and panels can all share it.
export const CONTAINER_WIDGET_TYPES = ['group', 'flip-widget', 'collection-widget'] as const;

export type ContainerWidgetType = typeof CONTAINER_WIDGET_TYPES[number];

export const isContainerWidgetType = (type: string | undefined | null): type is ContainerWidgetType =>
  type === 'group' || type === 'flip-widget' || type === 'collection-widget';
