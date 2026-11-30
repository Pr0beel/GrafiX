import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fromMm, normalizeSheetGeometry, parseLengthInput, type LengthUnit, type SheetGeometry } from '../plotter/sheetGeometry';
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
 * Режимы раскладки, которые действительно влияют на траекторию: раздельные буквы, свободный
 * межстрочный шаг (даже 0) и центральный разрыв. Изменения сохраняются автоматически.
 */
export function SheetControls({ settings, onChange }: { settings: StudioSettings; onChange: (next: StudioSettings) => void }) {
  const g = settings.geometry;
  const unit = settings.unit;
  const setGeometry = (patch: Partial<SheetGeometry>) =>
    onChange({ ...settings, geometry: normalizeSheetGeometry({ ...g, ...patch }) });

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
      <label style={fieldStyle}>
        <span>Единицы</span>
        <select value={unit} onChange={(event) => onChange({ ...settings, unit: event.target.value === 'cm' ? 'cm' : 'mm' })}>
          <option value='mm'>мм</option>
          <option value='cm'>см</option>
        </select>
      </label>
      <label style={checkStyle}>
        <input
          type='checkbox'
          checked={settings.separateLetters}
          onChange={(event) => onChange({ ...settings, separateLetters: event.target.checked })}
        />
        Раздельные буквы (без связок)
      </label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <label style={checkStyle}>
          <input
            type='checkbox'
            checked={settings.freeLineSpacing}
            onChange={(event) => onChange({ ...settings, freeLineSpacing: event.target.checked })}
          />
          Свободный межстрочный шаг
        </label>
        <LengthInput
          label='Шаг строк'
          valueMm={g.lineStepMm}
          unit={unit}
          disabled={!settings.freeLineSpacing}
          hint='Любое значение от 0: 0 — строки накладываются, 0,1 и меньше тоже допустимы'
          onCommit={(mm) => setGeometry({ lineStepMm: mm })}
        />
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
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
          label='Ширина разрыва'
          valueMm={g.centerGapMm}
          unit={unit}
          disabled={!g.centerGapEnabled}
          hint='Пустая полоса по середине листа (сгиб разворота): перо переезжает её с поднятым пером'
          onCommit={(mm) => setGeometry({ centerGapMm: mm, centerGapEnabled: mm > 0 })}
        />
      </div>
    </div>
  );
}
