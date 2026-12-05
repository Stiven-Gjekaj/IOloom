// Each test sees the English text of the interface, as the app shows it before the user picks a
// language (roadmap P14). Without this, a component that reads its text with `useTranslation`
// shows the keys, and a test that looks for a label does not find it.
import './frontend/locales/i18n'
