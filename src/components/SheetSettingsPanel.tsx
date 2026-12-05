import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  fromMm,
  linesPerPage,
  normalizeSheetGeometry,
  parseLengthInput,
  validateSecondPage,
  type LengthUnit,
  type Point,
  type QuarterTurn,
  type SecondPageSettings,
  type SheetGeometry,
} from '../plotter/sheetGeometry';
import { DEFAULT_STUDIO_SETTINGS, type StudioSettings } from '../lib/sheetSettingsStore';
import { Select } from "../components/ui/Select";

const fieldStyle: CSSProperties = { display: 'grid', gap: 2, fontSize: 13 };
const gridStyle: CSSProperties = { display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' };
const sectionStyle: CSSProperties = { display: 'grid', gap: 8, paddingBottom: 12 };
const checkStyle: CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 };

function format(value: number, unit: LengthUnit): string {
  return String(Number(fromMm(value, unit).toFixed(3))).replace('.', ',');
}

/**
 * Поле длины: принимает ввод с клавиатуры без нижнего порога (0, 0,1, .05), запятая и точка равноправны.
 * Каждое валидное значение сразу передаётся наверх, поэтому превью обновляется мгновенно.
 */
function LengthField(props: { label: string; valueMm: number; unit: LengthUnit; onCommit: (mm: number) => void; hint?: string }) {
  const { label, valueMm, unit, onCommit, hint } = props;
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
    </label>
  );
}

/** Безразмерное число (масштаб): та же логика ввода, без пересчёта единиц. */
function NumberField(props: { label: string; value: number; onCommit: (value: number) => void }) {
  return <LengthField label={props.label} valueMm={props.value} unit='mm' onCommit={props.onCommit} />;
}

export interface SheetSettingsPanelProps {
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
}

export function SheetSettingsPanel({ settings, onChange }: SheetSettingsPanelProps) {
  const g = settings.geometry;
  const s = settings.secondPage;
  const unit = settings.unit;

  const setGeometry = (patch: Partial<SheetGeometry>) =>
    onChange({ ...settings, geometry: normalizeSheetGeometry({ ...g, ...patch }) });
  const setSecond = (patch: Partial<SecondPageSettings>) => onChange({ ...settings, secondPage: { ...s, ...patch } });
  const setPoint = (index: 0 | 1, axis: 'x' | 'y', value: number) => {
    const points: [Point, Point] = [{ ...s.points[0] }, { ...s.points[1] }];
    points[index] = { ...points[index], [axis]: value };
    setSecond({ points });
  };

  const lines = linesPerPage(g);
  const problems = s.enabled ? validateSecondPage(g, s) : [];

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section style={sectionStyle}>
        <strong>Лист</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label style={checkStyle}>
            Единицы
            <Select value={unit} onChange={(event) => onChange({ ...settings, unit: event.target.value === 'cm' ? 'cm' : 'mm' })}>
              <option value='mm'>мм</option>
              <option value='cm'>см</option>
            </Select>
          </label>
          <button type='button' onClick={() => setGeometry({ widthMm: 210, heightMm: 297 })}>
            A4
          </button>
          <button type='button' onClick={() => setGeometry({ widthMm: 148, heightMm: 210 })}>
            A5
          </button>
          <button type='button' onClick={() => onChange(DEFAULT_STUDIO_SETTINGS)}>
            Сбросить
          </button>
        </div>
        <div style={gridStyle}>
          <LengthField label='Ширина' valueMm={g.widthMm} unit={unit} onCommit={(v) => setGeometry({ widthMm: v })} />
          <LengthField label='Высота' valueMm={g.heightMm} unit={unit} onCommit={(v) => setGeometry({ heightMm: v })} />
          <LengthField label='Шаг клетки' valueMm={g.cellMm} unit={unit} onCommit={(v) => setGeometry({ cellMm: v })} hint='По умолчанию 5 мм (0,5 см)' />
          <LengthField label='Поле сверху' valueMm={g.marginTopMm} unit={unit} onCommit={(v) => setGeometry({ marginTopMm: v })} />
          <LengthField label='Поле снизу' valueMm={g.marginBottomMm} unit={unit} onCommit={(v) => setGeometry({ marginBottomMm: v })} />
          <LengthField label='Поле слева' valueMm={g.marginLeftMm} unit={unit} onCommit={(v) => setGeometry({ marginLeftMm: v })} />
          <LengthField label='Поле справа' valueMm={g.marginRightMm} unit={unit} onCommit={(v) => setGeometry({ marginRightMm: v })} />
          <LengthField label='Красная строка' valueMm={g.redLineMm} unit={unit} onCommit={(v) => setGeometry({ redLineMm: v })} />
        </div>
      </section>

      <section style={sectionStyle}>
        <strong>Текст</strong>
        <div style={gridStyle}>
          <LengthField label='Высота строчных' valueMm={g.lowercaseHeightMm} unit={unit} onCommit={(v) => setGeometry({ lowercaseHeightMm: v })} />
          <LengthField label='Высота прописных' valueMm={g.uppercaseHeightMm} unit={unit} onCommit={(v) => setGeometry({ uppercaseHeightMm: v })} />
          <LengthField
            label='Межстрочный шаг'
            valueMm={g.lineStepMm}
            unit={unit}
            onCommit={(v) => setGeometry({ lineStepMm: v })}
            hint='Любое значение от 0: 0 — строки наложены друг на друга'
          />
        </div>
        <div style={{ fontSize: 12, opacity: 0.8 }}>
          {lines === null ? 'Строк на листе: без ограничения (шаг 0, строки накладываются)' : `Строк на листе: ${lines}`}
        </div>
        <label style={checkStyle}>
          <input type='checkbox' checked={g.snapToGrid} onChange={(event) => setGeometry({ snapToGrid: event.target.checked })} />
          Притягивать строки к линиям клетки
        </label>
        <label style={checkStyle}>
          <input
            type='checkbox'
            checked={settings.separateLetters}
            onChange={(event) => onChange({ ...settings, separateLetters: event.target.checked })}
          />
          Раздельные буквы (без связок)
        </label>
      </section>

      <section style={sectionStyle}>
        <strong>Центральный отступ / разрыв</strong>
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
          Оставлять пустой промежуток посередине
        </label>
        <div style={gridStyle}>
          <LengthField label='Ширина разрыва' valueMm={g.centerGapMm} unit={unit} onCommit={(v) => setGeometry({ centerGapMm: v })} />
        </div>
      </section>

      <section style={sectionStyle}>
        <strong>Вторая страница (переворот листа)</strong>
        <label style={checkStyle}>
          <input type='checkbox' checked={s.enabled} onChange={(event) => setSecond({ enabled: event.target.checked })} />
          Работать с двумя страницами и калибровкой по двум точкам
        </label>
        <div style={gridStyle}>
          <LengthField label='Высокий подъём при калибровке' valueMm={s.liftHeightMm} unit={unit} onCommit={(v) => setSecond({ liftHeightMm: v })} />
          <LengthField label='Точка 1: X' valueMm={s.points[0].x} unit={unit} onCommit={(v) => setPoint(0, 'x', v)} />
          <LengthField label='Точка 1: Y' valueMm={s.points[0].y} unit={unit} onCommit={(v) => setPoint(0, 'y', v)} />
          <LengthField label='Точка 2: X' valueMm={s.points[1].x} unit={unit} onCommit={(v) => setPoint(1, 'x', v)} />
          <LengthField label='Точка 2: Y' valueMm={s.points[1].y} unit={unit} onCommit={(v) => setPoint(1, 'y', v)} />
          <NumberField label='Масштаб шрифта (×)' value={s.fontScale} onCommit={(v) => setSecond({ fontScale: v })} />
          <label style={fieldStyle}>
            <span>Масштаб применяется ко</span>
            <Select value={s.scaledPage} onChange={(event) => setSecond({ scaledPage: event.target.value === '1' ? 1 : 2 })}>
              <option value='2'>второй странице</option>
              <option value='1'>первой странице (обратный сценарий)</option>
            </Select>
          </label>
          <label style={fieldStyle}>
            <span>Поворот листа</span>
            <Select value={s.rotationDeg} onChange={(event) => setSecond({ rotationDeg: Number(event.target.value) as QuarterTurn })}>
              <option value={0}>0°</option>
              <option value={90}>90°</option>
              <option value={180}>180°</option>
              <option value={270}>270°</option>
            </Select>
          </label>
          <LengthField label='Смещение X' valueMm={s.offsetXMm} unit={unit} onCommit={(v) => setSecond({ offsetXMm: v })} />
          <LengthField label='Смещение Y' valueMm={s.offsetYMm} unit={unit} onCommit={(v) => setSecond({ offsetYMm: v })} />
        </div>
        {problems.map((problem) => (
          <div key={problem} style={{ fontSize: 12, color: '#d93025' }}>
            {problem}
          </div>
        ))}
      </section>

      <section style={sectionStyle}>
        <strong>Превью</strong>
        <label style={checkStyle}>
          <input
            type='checkbox'
            checked={settings.showGostDimensions}
            onChange={(event) => onChange({ ...settings, showGostDimensions: event.target.checked })}
          />
          Показать размеры ГОСТ 2.307 (только на превью, на плоттер не отправляются)
        </label>
        <label style={checkStyle}>
          <input
            type='checkbox'
            checked={settings.showTravelMoves}
            onChange={(event) => onChange({ ...settings, showTravelMoves: event.target.checked })}
          />
          Показывать холостые переезды
        </label>
      </section>
    </div>
  );
}
