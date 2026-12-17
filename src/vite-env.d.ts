/// <reference types="vite/client" />

declare module '*.css' {
  const content: string;
  export default content;
}

declare module '*.ttf' {
  const src: string;
  export default src;
}

// نقطة الحقن الوحيدة للمفتاح العام (انظر src/lib/licenseKeys.ts)
interface ImportMetaEnv {
  readonly VITE_AGRI_PUBLIC_KEY_HEX?: string;
  readonly VITE_AGRI_PRODUCT_ID?: string;
  readonly VITE_AGRI_ANNOUNCE_URL?: string;
  readonly VITE_AGRI_ANNOUNCE_PUBKEY_HEX?: string;
}
