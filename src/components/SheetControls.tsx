import { useEffect, useId, useRef, useState } from 'react';
import { fromMm, normalizeSheetGeometry, parseLengthInput, type LengthUnit, type SheetGeometry } from '../plotter/sheetGeometry';
import ParamHint from './plotter/ParamHint';
import Toggle from './settings/controls/Toggle';
import type { StudioSettings } from '../lib/sheetSettingsStore';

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
  const id = useId();
  const [text, setText] = useState(() => format(valueMm, unit));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(format(valueMm, unit));
  }, [valueMm, unit]);
  return (
    <div className='oh-field' title={hint}>
      <label htmlFor={id}>{label}</label>
      <span className='oh-number'>
        <input
          id={id}
          type='text'
          inputMode='decimal'
          disabled={disabled}
          value={text}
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
        <em aria-hidden='true'>мм</em>
      </span>
    </div>
  );
}

/**
 * Раскладка листа: межстрочный шаг (по клетке / свободный), отступ между абзацами, раздельные буквы и центральный разрыв.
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
  const tight = free && minLineStepMm > 0 && g.lineStepMm < minLineStepMm;
  const commitStep = (mm: number) => {
    if (free) {
      setGeometry({ lineStepMm: mm });
      return;
    }
    // По клетке шаг не бывает меньше 0,8 высоты шрифта: меньшее значение сразу переводит в «Свободный».
    if (mm < minLineStepMm)
      onChange({ ...settings, freeLineSpacing: true, geometry: normalizeSheetGeometry({ ...g, lineStepMm: mm }) });
    else grid!.onLineHeightMm(mm);
  };

  return (
    <div className='sheet-controls'>
      <div className='sheet-controls-block'>
        <span className='oh-field-title'>Межстрочный шаг</span>
        <div className='oh-segmented sheet-controls-mode' role='group' aria-label='Режим шага строк'>
          <button type='button' aria-pressed={!free} disabled={!grid} onClick={() => onChange({ ...settings, freeLineSpacing: false })}>
            По клетке
          </button>
          <button type='button' aria-pressed={free} onClick={() => onChange({ ...settings, freeLineSpacing: true })}>
            Свободный
          </button>
        </div>
        <LengthInput
          label='Шаг'
          valueMm={free ? g.lineStepMm : grid!.lineHeightMm}
          unit={unit}
          hint='Расстояние между базовыми линиями строк. В режиме «Свободный» применяется ровно заданное значение, хоть 1 мм'
          onCommit={commitStep}
        />
        {tight && (
          <span role='status' className='oh-note'>
            {`Шаг меньше высоты букв: строки будут налезать друг на друга`}
          </span>
        )}
      </div>
      <ParamHint kind='paragraphGap'>
        <Toggle
          checked={settings.paragraphGapEnabled}
          onChange={(value) => onChange({ ...settings, paragraphGapEnabled: value })}
          label='Отступ между абзацами в мм'
        >
          <LengthInput
            label='Между абзацами'
            valueMm={settings.paragraphGapMm}
            unit={unit}
            hint='Свободное место после каждого абзаца, отдельно от шага строк. Заменяет «Интервал после абзаца» в процентах'
            onCommit={(mm) => onChange({ ...settings, paragraphGapMm: Math.max(0, Math.min(1000, mm)) })}
          />
        </Toggle>
      </ParamHint>
      <ParamHint kind='separate'>
        <Toggle
          checked={settings.separateLetters}
          onChange={(value) => onChange({ ...settings, separateLetters: value })}
          label='Раздельные буквы (без связок)'
        />
      </ParamHint>
      <ParamHint kind='centerGap'>
        <Toggle
          checked={g.centerGapEnabled}
          onChange={(value) =>
            setGeometry({
              centerGapEnabled: value,
              centerGapMm: value && g.centerGapMm <= 0 ? 20 : g.centerGapMm,
            })
          }
          label='Центральный разрыв'
        >
          <LengthInput
            label='Ширина разрыва'
            valueMm={g.centerGapMm}
            unit={unit}
            hint='Свободная полоса по сгибу разворота: обе страницы отступают от корешка на половину этой ширины, перо переезжает её поднятым'
            onCommit={(mm) => setGeometry({ centerGapMm: mm })}
          />
        </Toggle>
      </ParamHint>
    </div>
  );
}
