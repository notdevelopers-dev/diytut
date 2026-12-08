/** id панелі вкладок PillTabs: на неї вказує aria-controls кожної вкладки */
export const pillTabPanelId = (idPrefix: string) => `${idPrefix}-panel`

/** id вкладки PillTabs: ним панель підписується через aria-labelledby */
export const pillTabId = (idPrefix: string, id: string) =>
  `${idPrefix}-tab-${id}`
