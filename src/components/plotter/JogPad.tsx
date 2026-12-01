import { emitPlotterMotion } from "./motionEvents";

const STEPS = [1, 5, 10, 25];

/**
 * Крестовина ручного сдвига: X−/X+/Y+/Y−, шаг 1/5/10/25 мм и подъём/опускание пера.
 * Направления проходят через workspace.jog, поэтому инверсия и обмен осей профиля учитываются там же.
 */
export default function JogPad({ workspace, disabled = false, showPen = true }: { workspace: any; disabled?: boolean; showPen?: boolean }) {
  const { config, plotter } = workspace;
  const demo = !workspace.connected;
  const blocked = !demo && (disabled || workspace.running || plotter.operationBusy || workspace.emergencyStopped);
  const step = Number(config.jogDistance) || 1;
  const jog = (dx: number, dy: number) => { emitPlotterMotion({ type: "jog", dx, dy }); return demo ? undefined : workspace.jog(dx, dy); };
  return (
    <div className="jog-pad" aria-label="Ручное перемещение">
      <div className="jog-pad-steps" role="group" aria-label="Шаг, мм">
        {STEPS.map((value) => (
          <button key={value} type="button" className="oh-button is-quiet" aria-pressed={step === value}
            onClick={() => workspace.updateConfig("jogDistance", value)}>
            {value} мм
          </button>
        ))}
      </div>
      <div className="jog-pad-cross">
        <button type="button" data-plotter-motion="" className="oh-button" aria-label="Y+ (вперёд)" disabled={blocked}
          style={{ gridArea: "up" }} onClick={() => jog(0, -step)}>Y+</button>
        <button type="button" data-plotter-motion="" className="oh-button" aria-label="X− (влево)" disabled={blocked}
          style={{ gridArea: "left" }} onClick={() => jog(-step, 0)}>X−</button>
        <output style={{ gridArea: "mid" }}>{step} мм</output>
        <button type="button" data-plotter-motion="" className="oh-button" aria-label="X+ (вправо)" disabled={blocked}
          style={{ gridArea: "right" }} onClick={() => jog(step, 0)}>X+</button>
        <button type="button" data-plotter-motion="" className="oh-button" aria-label="Y− (назад)" disabled={blocked}
          style={{ gridArea: "down" }} onClick={() => jog(0, step)}>Y−</button>
      </div>
      {showPen && (
        <div className="oh-button-row">
        <button type="button" data-plotter-motion="" className="oh-button" disabled={blocked} onClick={() => { emitPlotterMotion({ type: "pen", down: false }); if (!demo) workspace.pen(true); }}>Поднять перо</button>
        <button type="button" data-plotter-motion="" className="oh-button" disabled={blocked} onClick={() => { emitPlotterMotion({ type: "pen", down: true }); if (!demo) workspace.pen(false); }}>Опустить перо</button>
      </div>
      )}
    </div>
  );
}
