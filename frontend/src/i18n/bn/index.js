// The Bangla wording, keyed by the English exactly as the code writes it. "{0}", "{1}" mark the
// parts the code fills in (a number, a name); put them wherever Bangla grammar wants them.
// One file per part of the site keeps each list short. Brand names (Utshob, bKash, Telegram,
// SSLCommerz, Gemini) stay as they are. When the same English is in two files, the later one wins.
import common from './common.js'
import componentsA from './components-a.js'
import componentsB from './components-b.js'
import componentsC from './components-c.js'
import componentsD from './components-d.js'
import lib from './lib.js'
import pagesA from './pages-a.js'
import pagesB from './pages-b.js'
import pagesC from './pages-c.js'
import pagesD from './pages-d.js'
import backendA from './backend-a.js'
import backendB from './backend-b.js'

export default {
  ...common,
  ...componentsA,
  ...componentsB,
  ...componentsC,
  ...componentsD,
  ...lib,
  ...pagesA,
  ...pagesB,
  ...pagesC,
  ...pagesD,
  ...backendA,
  ...backendB,
}
