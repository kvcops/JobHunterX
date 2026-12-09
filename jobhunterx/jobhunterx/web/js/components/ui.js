// Shared presentational components and motion hooks. No data fetching here.
// The components are grouped under js/components/ui/; this file re-exports them so `import … from './ui.js'` keeps working.
export { Icon } from './ui/icons.js';
export { reduced, useCountUp, CountUp, useMounted } from './ui/motion.js';
export {
  Spinner,
  Button,
  Badge,
  VERDICT_TONE,
  ScoreRing,
  Stat,
  Meter,
  Skeleton,
  EmptyState,
  ErrorBox,
  Notice,
  Field,
  Monogram,
  PageHead,
} from './ui/primitives.js';
export { ChipsInput, AutoTextarea, Seg, Tabs } from './ui/forms.js';
export { Orb, ScanDoc, Elapsed, UPLOAD_STAGES, uploadStageLabel } from './ui/loaders.js';
export { useFocusTrap, ConfirmDialog, Toasts, Drawer, usePhonePane, Popover } from './ui/overlays.js';
export { Portal, Select, ComboInput } from './ui/select.js';
