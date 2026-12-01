import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fromMm, normalizeSheetGeometry, parseLengthInput, type LengthUnit, type SheetGeometry } from '../plotter/sheetGeometry';
import ParamHint from './plotter/ParamHint';
import type { StudioSettings } from '../lib/sheetSettingsStore';

const fieldStyle: CSSProperties = { display: 'grid', gap: 2, fontSize: 13 };
const checkStyle: CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 };

function format(value: number, unit: LengthUnit): string {
  return String(Number(fromMm(value, unit).toFixed(3))).replace('.', ',');
}

/** Поле длины: принимает ввод с клавиатуры без нижнего порога (0, 0,1, .05); каждое валидное значение сразу применяется. */
function LengthInput(props: {
  label: string;
  valueMm: number;
  unit: LengthUnit;
  disabled?: boolean;
  hint?: string;
  onCommit: (mm: number) => void;
}) {
  const { label, valueMm, unit, disabled, hint, onCommit } = props;
  const [text, setText] = useState(() => format(valueMm, unit));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(format(valueMm, unit));
  }, [valueMm, unit]);
  return (
    <label style={fieldStyle} title={hint}>
      <span>{label}</span>
      <input
        type='text'
        inputMode='decimal'
        disabled={disabled}
        value={text}
        style={{ width: 110 }}
        onFocus={() => {
          focused.current = true;
        }}
        onBlur={() => {
          focused.current = false;
          setText(format(valueMm, unit));
        }}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const mm = parseLengthInput(next, unit);
          if (mm !== null) onCommit(mm);
        }}
      />
    </label>
  );
}

/**
 * Раскладка листа: межстрочный шаг (по клетке / свободный), раздельные буквы и центральный разрыв.
 * Всё в миллиметрах; изменения сохраняются автоматически.
 */
export function SheetControls({
  settings,
  onChange,
  minLineStepMm = 0,
  grid,
}: {
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
  minLineStepMm?: number;
  /** Шаг «по клетке»: текущий шаг в мм и запись нового значения в интервал строк документа. */
  grid?: { lineHeightMm: number; onLineHeightMm: (mm: number) => void };
}) {
  const g = settings.geometry;
  const unit: LengthUnit = 'mm';
  const setGeometry = (patch: Partial<SheetGeometry>) =>
    onChange({ ...settings, geometry: normalizeSheetGeometry({ ...g, ...patch }) });
  const free = settings.freeLineSpacing || !grid;
  const tooSmall = free && minLineStepMm > 0 && g.lineStepMm < minLineStepMm;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={{ fontSize: 13 }}>Межстрочный шаг</span>
        <div className='oh-segmented' role='group' aria-label='Режим шага строк'>
          <button type='button' aria-pressed={!free} disabled={!grid} onClick={() => onChange({ ...settings, freeLineSpacing: false })}>
            По клетке
          </button>
          <button type='button' aria-pressed={free} onClick={() => onChange({ ...settings, freeLineSpacing: true })}>
            Свободный
          </button>
        </div>
        <LengthInput
          label='Шаг, мм'
          valueMm={free ? g.lineStepMm : grid!.lineHeightMm}
          unit={unit}
          hint='Не меньше 0,8 высоты шрифта: при меньшем значении в задании применяется этот минимум'
          onCommit={(mm) => (free ? setGeometry({ lineStepMm: mm }) : grid!.onLineHeightMm(Math.max(mm, minLineStepMm)))}
        />
        {tooSmall && (
          <span role='status' style={{ fontSize: 12, color: '#e4c18b' }}>
            {`Шаг меньше безопасного: в задании будет ${String(Number(minLineStepMm.toFixed(1))).replace('.', ',')} мм`}
          </span>
        )}
      </div>
      <ParamHint kind='separate'>
      <label style={checkStyle}>
        <input
          type='checkbox'
          checked={settings.separateLetters}
          onChange={(event) => onChange({ ...settings, separateLetters: event.target.checked })}
        />
        Раздельные буквы (без связок)
      </label>
      </ParamHint>
      <ParamHint kind='centerGap'>
      <div style={{ display: 'grid', gap: 6 }}>
        <label style={checkStyle}>
          <input
            type='checkbox'
            checked={g.centerGapEnabled}
            onChange={(event) =>
              setGeometry({
                centerGapEnabled: event.target.checked,
                centerGapMm: event.target.checked && g.centerGapMm <= 0 ? 20 : g.centerGapMm,
              })
            }
          />
          Центральный разрыв
        </label>
        <LengthInput
          label='Ширина разрыва, мм'
          valueMm={g.centerGapMm}
          unit={unit}
          disabled={!g.centerGapEnabled}
          hint='Пустая полоса по середине листа (сгиб разворота): перо переезжает её с поднятым пером'
          onCommit={(mm) => setGeometry({ centerGapMm: mm, centerGapEnabled: mm > 0 })}
        />
      </div>
      </ParamHint>
    </div>
  );
}
