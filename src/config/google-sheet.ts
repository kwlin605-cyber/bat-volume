// Browser identifiers for this site's OAuth client and owner-only API deployment.
export const googleSheet = {
  clientId: '309024568610-s2aab4uhog26c3n9jntb9hto2ib5qr7r.apps.googleusercontent.com',
  deploymentId: 'AKfycbx_hd9nkTUV4_gvdn_5NsT0-sWi0p3GWCyPG3ZWAQsDvPUHVrY6q5rwgvxCXxwiX4T7',
  scope: 'https://www.googleapis.com/auth/spreadsheets',
  publicMaterialsUrl: (import.meta.env.VITE_MATERIALS_PUBLIC_URL as string | undefined)?.trim()
    || 'https://script.google.com/macros/s/AKfycbzpOdzM0KQyNU8yHWj6Ytr_NLYduZMbCdhNdtlau5HoHB4oMm-yksKuk2XC_hN3oQDY/exec',
  expectedName: '球棒秤重',
} as const
