import { serializePlotterGcode } from "../../gcode/penModel";
import { Fragment, useMemo, useState } from "react";
import { calibrationMode, createPenCalibration } from "../../plotter/penCalibration";
import { downloadFile } from "../../lib/files";

export default function PenCalibrationSheet({ workspace }) {
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const { config } = workspace;
  const sheet = useMemo(() => config.penMode === "laser" ? null : createPenCalibration(config), [config]);
  if (!sheet) return null;
  const candidate = sheet.candidates.find((c) => c.id === selected);
  const mode = calibrationMode(config);
  const variablePressure = mode !== "speed";
  const columns = sheet.candidates.filter((c) => c.row === sheet.candidates[0].row).sort((a, b) => a.col - b.col);
  const rows = Array.from(new Map(sheet.candidates.map((c) => [c.row, c])).values()).sort((a, b) => a.row - b.row);
  const pressureLabel = (c) => mode === "stepper"
    ? `${c.pressureMm.toLocaleString("ru-RU")} мм`
    : mode === "servo" ? `${Math.round(c.pressure * 100)}%` : "";
  return (
    <section className="device-card" id="device-tuning" aria-labelledby="device-tuning-title">
            <h2 id="device-tuning-title">Подобрать перо и скорость</h2>
      <div className="pen-calibration-body">
        <div className="pen-grid-wrap">
          <p className="pen-grid-axis-note">
            {mode === "servo"
              ? "Строки — скорость, столбцы — прижим пера. Нажмите на образец, который получился чище всего."
              : mode === "stepper" ? "Строки — скорость, столбцы — прижим ниже касания. Нажмите на лучший образец."
              : "Сравнивается скорость. Чтобы сравнить и прижим, отметьте касание бумаги в настройке пера."}
          </p>
          <div className="pen-grid" role="radiogroup" aria-label="Образцы тестового листа"
            style={{ gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))` }}>
            <span className="pen-grid-corner" aria-hidden="true">{variablePressure ? "скорость ↓ · прижим →" : "скорость"}</span>
            {columns.map((c) => <span className="pen-grid-head" key={`h${c.col}`}>{pressureLabel(c)}</span>)}
            {rows.map((r) => (
              <Fragment key={`r${r.row}`}>
                <span className="pen-grid-head is-row">{r.feedRate} мм/мин</span>
                {sheet.candidates.filter((c) => c.row === r.row).sort((a, b) => a.col - b.col).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={selected === c.id}
                    className={`pen-grid-cell${selected === c.id ? " is-selected" : ""}`}
                    title={`${c.id} · ${c.feedRate} мм/мин${variablePressure ? ` · ${pressureLabel(c)}` : ""}`}
                    onClick={() => { setSelected(selected === c.id ? "" : c.id); setNotice(""); }}
                  >
                    <strong>{c.id}</strong>
                    <small>{c.feedRate}{variablePressure ? ` · ${pressureLabel(c)}` : ""}</small>
                  </button>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
        <div className="pen-calibration-actions">
          <button
            className="oh-button" data-plotter-motion=""
            type="button"
            disabled={!workspace.deviceReadiness.canStart || !sheet.withinWorkArea}
            onClick={async () => {
              setNotice("");
              const success = await workspace.runPenCalibration(sheet);
              setNotice(success
                ? "Проба завершена. Выберите лучший образец на бумаге."
                : "Проба не завершена. Проверьте сообщение и готовность плоттера.");
            }}
          >
            Написать пробу на плоттере
          </button>
          <button
            className="oh-button"
            type="button"
            disabled={!sheet.withinWorkArea}
            onClick={() =>
              downloadFile(
                config.profile === "ebb"
                  ? "pen-calibration.ebb"
                  : "pen-calibration.gcode",
                serializePlotterGcode(sheet.commands, sheet.checkConfig || config),
                "text/plain",
              )
            }
          >
            Скачать тестовое задание
          </button>
        </div>
        {!sheet.withinWorkArea && (
          <p className="plotter-error" role="alert">
            Лист выходит за рабочую область. Проверьте размеры и направление
            осей.
          </p>
        )}
        <button
          className="oh-button is-primary pen-calibration-apply"
          type="button"
          disabled={
            !candidate || workspace.running || workspace.calibrationActive
          }
          onClick={() => {
            if (!candidate) return;
            workspace.updateConfig("feedRate", candidate.feedRate);
            if (mode === "servo")
              workspace.updateConfig("penDown", candidate.penDown);
            if (mode === "stepper")
              void workspace.adjustPenGeometry({ pressure: candidate.pressureMm });
            setSelected("");
            setNotice("Параметры сохранены в профиле плоттера.");
          }}
        >
          Применить к профилю
        </button>
        {notice && (
          <p className="pen-calibration-notice" role="status">
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}
