import { CONSTANTS } from '@root/backend/shared/utils/app-constants/types'
import z from 'zod'

const {
  theme: { variants },
} = CONSTANTS as { theme: { variants: Record<string, string> } }

const ThemeSchema = z.string().refine((theme) => Object.values(variants).includes(theme))

const StoreSchema = z.object({
  last_projects: z.array(z.string()),
  theme: z.string(),
  window: z.object({
    bounds: z.object({
      width: z.number(),
      height: z.number(),
      x: z.number(),
      y: z.number(),
    }),
  }),
  // Absent key is the signed-out state. `refreshToken` is a base64 `safeStorage` ciphertext, never the raw token.
  edge_session: z
    .object({
      refreshToken: z.string(),
    })
    .optional(),
  // The update check when the editor opens (DOPE-486). Manual "Check for Updates" works either way.
  auto_update_check: z.boolean(),
  // Autosave every 10 minutes (upstream issue 443). On by default.
  autosave: z.boolean(),
  // Course mode hides the features that the automation course does not use. Off by default.
  course_mode: z.boolean(),
  // The zoom factor of the editor window, from 0.5 to 2. 1 by default.
  ui_zoom: z.number(),
  // The language of the user interface: 'en' or 'sq'. English by default.
  language: z.string(),
})

export { StoreSchema, ThemeSchema }
