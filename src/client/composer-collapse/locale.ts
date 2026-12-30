import type {} from '@deepseek-ai/dsh-client-ui-slots'

export const NS = 'dsh-mobile-composer-collapse'

export const LABELS = {
  en: { expand: 'Expand message field', attachments: 'Unsent attachments' },
  zh: { expand: '展开输入框', attachments: '有未发送的附件' },
  ja: { expand: '入力欄を展開', attachments: '未送信の添付ファイル' },
  de: { expand: 'Eingabefeld ausklappen', attachments: 'Nicht gesendete Anhänge' },
  es: { expand: 'Expandir el campo de mensaje', attachments: 'Archivos adjuntos sin enviar' },
  fr: { expand: 'Déployer le champ de message', attachments: 'Pièces jointes non envoyées' },
  pt: { expand: 'Expandir o campo de mensagem', attachments: 'Anexos não enviados' },
  ru: { expand: 'Развернуть поле ввода', attachments: 'Неотправленные вложения' },
} as const

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof LABELS.en
  }
}
