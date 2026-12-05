import { TrajectoryPlayer } from './TrajectoryPlayer';
import { SheetSettingsPanel } from './SheetSettingsPanel';
import { useStudioSettings } from '../hooks/useStudioSettings';
import type { StrokeLike } from '../plotter/trajectoryPlayback';

/**
 * Превью с анимацией и панелью настроек листа: любое изменение параметров сразу меняет
 * геометрию и слой размеров, а настройки автоматически сохраняются.
 */
export function SheetStudio({ strokes }: { strokes: ReadonlyArray<StrokeLike> }) {
  const [settings, setSettings] = useStudioSettings();
  return (
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1.4fr) minmax(260px, 1fr)' }}>
      <TrajectoryPlayer
        geometry={settings.geometry}
        strokes={strokes}
        showGost={settings.showGostDimensions}
        showTravel={settings.showTravelMoves}
        secondPage={settings.secondPage}
      />
      <SheetSettingsPanel settings={settings} onChange={setSettings} />
    </div>
  );
}
