import { loadLanguage } from './i18n'
import './styles.css'

// The words come first: labels are read as the screens load.
loadLanguage().then(() => import('./start.jsx'))
