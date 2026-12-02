import { BUILTIN_GFONT_OPTIONS } from "../../plotter/gfont";
import { STRUCTURE_CONTROLS } from "../../handwriting/structure";
import { PAGE_SIZES } from "../../app/config";
import { fonts } from "../../fonts";
import FontPicker from "./controls/FontPicker";
import RangeControl from "./controls/RangeControl";
import ParamHint from "../plotter/ParamHint";
import Toggle from "./controls/Toggle";
import NaturalnessReport from "./NaturalnessReport";
import { HANDWRITING_PROFILES } from "../../handwriting/profiles";
import HandwritingSamples from "./HandwritingSamples";
import { SheetControls } from "../SheetControls";
import { useId, useState } from "react";
import Icon from "../Icon";
import MenuButton from "../shell/MenuButton";
import { Select } from "../../components/ui/Select";

const TABS = [
  ["text", "Текст"],
  ["sheet", "Лист"],
  ["hand", "Почерк"],
] as const;
type SettingsTab = (typeof TABS)[number][0];

function readTab(): SettingsTab {
  try {
    const value = sessionStorage.getItem("openhand.settings-tab");
    return value === "sheet" || value === "hand" ? value : "text";
  } catch {
    return "text";
  }
}

const PARAGRAPH_KEYS = ["paragraphIndent", "paragraphGap", "wordSpacing"];

const PX_TO_MM = 25.4 / 96;

/** Поле в миллиметрах: в настройках значение хранится в px, в интерфейсе — в мм. */
function MarginField({ label, value, onChange }) {
  const id = useId();
  const mm = Math.round(value * PX_TO_MM * 10) / 10;
  return (
    <div className="oh-field">
      <label htmlFor={id}>{label}</label>
      <span className="oh-number">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          max={60}
          step={0.5}
          value={mm}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) onChange(Math.max(0, Math.min(220, Math.round(next / PX_TO_MM))));
          }}
        />
        <em aria-hidden="true">мм</em>
      </span>
    </div>
  );
}

export default function SettingsPanel({
  settings,
  metrics,
  updateSetting,
  updateFontSelection,
  customPlotterFonts,
  uploadCustomFont,
  updatePageSize,
  resetSettings,
  togglePoolFont,
  presets,
  activePreset,
  selectPreset,
  savePreset,
  deletePreset,
  renamePreset,
  exportSettings,
  importSettings,
  plotterWorkspace,
  naturalnessReport,
  applyNaturalnessFix,
  applyHandwritingProfile,
  closeSettings,
  settingsCollapsed,
  studio,
  setStudio,
}) {
  const tabsId = useId();
  const presetId = useId();
  const [tab, setTab] = useState<SettingsTab>(readTab);
  const chooseTab = (next: SettingsTab) => {
    setTab(next);
    try {
      sessionStorage.setItem("openhand.settings-tab", next);
    } catch {
      /* Optional preference. */
    }
  };

  const confirmReset = () => {
    if (window.confirm("Вернуть все настройки документа (шрифт, лист, почерк, интервалы) к значениям по умолчанию? Текст документа не изменится."))
      resetSettings();
  };

  const structureControl = (control) => (
    <RangeControl
      key={control.key}
      label={control.label}
      value={settings[control.key] ?? control.initial}
      min={control.min}
      max={control.max}
      suffix="%"
      disabled={"plotterOnly" in control && settings.fontType !== "plotter"}
      hint={control.hint}
      onChange={(value) => updateSetting(control.key, value)}
    />
  );
  const paragraphControls = STRUCTURE_CONTROLS.filter((control) => PARAGRAPH_KEYS.includes(control.key));
  const wordControls = STRUCTURE_CONTROLS.filter((control) => !PARAGRAPH_KEYS.includes(control.key));
  const profileLocked =
    plotterWorkspace.running || plotterWorkspace.calibrationActive ||
    plotterWorkspace.plotter.operationBusy || plotterWorkspace.plotter.status === "connecting";

  return (
    <aside
      className="settings-panel panel oh-inspector"
      aria-hidden={settingsCollapsed}
      inert={settingsCollapsed || plotterWorkspace.running}
    >
      <div className="oh-toolbar inspector-header">
        <label className="oh-inline-label" htmlFor={presetId}>
          Пресет
        </label>
        <Select
          id={presetId}
          className="oh-select"
          value={activePreset}
          onChange={(event) => selectPreset(event.target.value)}
        >
          <option value="">Без пресета</option>
          {Object.keys(presets).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
        <MenuButton
          iconOnly
          icon="more"
          label="Пресеты и файлы настроек"
          align="end"
          items={[
            { label: "Сохранить пресет…", onSelect: savePreset },
            { label: "Переименовать пресет…", onSelect: renamePreset, disabled: !activePreset, hint: "Сначала выберите пресет" },
            { label: "Сбросить все настройки…", onSelect: confirmReset, danger: true },
            { label: "Удалить пресет…", onSelect: deletePreset, disabled: !activePreset, danger: true, hint: "Сначала выберите пресет" },
            { label: "Экспорт настроек в JSON", onSelect: exportSettings },
            { label: "Импорт настроек из JSON…", onSelect: importSettings },
          ]}
        />
        <button
          type="button"
          className="oh-icon-button settings-close"
          onClick={closeSettings}
          aria-label="Закрыть настройки"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="oh-segmented settings-tabs" role="tablist" aria-label="Группы настроек">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            id={`${tabsId}-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-pressed={tab === id}
            aria-controls={`${tabsId}-panel`}
            onClick={() => chooseTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className="oh-inspector-body"
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
      >
        {tab === "text" && (
          <>
            <section className="oh-group">
              <h3 className="oh-group-title">Шрифт</h3>
              <FontPicker
                fontType={settings.fontType}
                value={settings.fontFamily}
                plotterFontId={settings.plotterFontId}
                onChange={updateFontSelection}
                customFonts={customPlotterFonts}
                onUpload={uploadCustomFont}
              />
              {settings.fontType !== "plotter" && (
                <p className="oh-callout" role="note">
                  Для записи пером выберите однолинейный GFont.
                </p>
              )}
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Размер и строки</h3>
              <RangeControl
                label="Высота букв"
                value={Math.round(settings.fontSize * PX_TO_MM * 10) / 10}
                min={Math.round(12 * PX_TO_MM * 10) / 10}
                max={Math.round(64 * PX_TO_MM * 10) / 10}
                step={0.1}
                suffix=" мм"
                onChange={(value) => updateSetting("fontSize", Math.max(12, Math.min(64, Math.round(value / PX_TO_MM))))}
              />
              {settings.fontType !== "plotter" && (
                <RangeControl
                  label="Поворот текста"
                  value={settings.textRotation}
                  min={-8}
                  max={8}
                  step={0.1}
                  suffix="°"
                  onChange={(value) => updateSetting("textRotation", value)}
                />
              )}
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Абзацы</h3>
              {paragraphControls.map(structureControl)}
              <Toggle checked={settings.compactLayout} onChange={(value) => updateSetting("compactLayout", value)} label="Компактная разбивка">
                <small>Убирает лишние пустые строки. Несколько заданий размещаются на одной странице, если хватает места; заголовок остаётся с началом решения.</small>
              </Toggle>
            </section>
          </>
        )}
        {tab === "sheet" && (
          <>
            <section className="oh-group">
              <h3 className="oh-group-title">Формат</h3>
              <div className="page-format-row oh-format-row">
                <Select
                  className="oh-select"
                  value={settings.pageSize}
                  onChange={(event) => updatePageSize(event.target.value)}
                  aria-label="Формат страницы"
                >
                  {Object.entries(PAGE_SIZES).map(([key, page]) => (
                    <option value={key} key={key}>
                      {page.label}
                    </option>
                  ))}
                </Select>
                <div className="oh-segmented" role="group" aria-label="Ориентация">
                  <button
                    type="button"
                    aria-pressed={settings.pageOrientation !== "landscape"}
                    onClick={() => updateSetting("pageOrientation", "portrait")}
                  >
                    Книжная
                  </button>
                  <button
                    type="button"
                    aria-pressed={settings.pageOrientation === "landscape"}
                    onClick={() => updateSetting("pageOrientation", "landscape")}
                  >
                    Альбомная
                  </button>
                </div>
              </div>
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Поля листа (мм)</h3>
              <div className="oh-field-grid">
                <MarginField label="Сверху" value={settings.marginTop} onChange={(value) => updateSetting("marginTop", value)} />
                <MarginField label="Снизу" value={settings.marginBottom} onChange={(value) => updateSetting("marginBottom", value)} />
                <MarginField label={settings.pageSize === "NotebookSpread" ? "От внешнего края" : "Слева"} value={settings.marginLeft} onChange={(value) => updateSetting("marginLeft", value)} />
                {settings.pageSize !== "NotebookSpread" && <MarginField label="Справа" value={settings.marginRight ?? 38} onChange={(value) => updateSetting("marginRight", value)} />}
                {settings.pageSize !== "NotebookSpread" && <MarginField label="Слева на чётных" value={settings.marginLeftEven} onChange={(value) => updateSetting("marginLeftEven", value)} />}
              </div>
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Раскладка</h3>
              <SheetControls
                settings={studio}
                onChange={setStudio}
                minLineStepMm={settings.fontSize * 0.8 * PX_TO_MM}
                grid={{
                  lineHeightMm: Math.round(settings.fontSize * settings.lineHeight * PX_TO_MM * 10) / 10,
                  onLineHeightMm: (mm) => updateSetting("lineHeight", Math.max(0.8, Math.min(2.5, Math.round((mm / PX_TO_MM / settings.fontSize) * 100) / 100))),
                }}
              />
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Бумага</h3>
              <Toggle checked={settings.paperTexture} onChange={(value) => updateSetting("paperTexture", value)} label="Фактура бумаги" />
            </section>
          </>
        )}
        {tab === "hand" && (
          <>
            <section className="oh-group">
              <label className="oh-group-title" htmlFor={`${tabsId}-profile`}>Профиль автора</label>
              <Select
                id={`${tabsId}-profile`}
                className="oh-select"
                value={settings.handwritingProfile}
                disabled={profileLocked}
                onChange={(event) => applyHandwritingProfile(event.target.value)}
              >
                {Object.entries(HANDWRITING_PROFILES).map(([id, profile]) => (
                  <option value={id} key={id}>
                    {profile.label}
                  </option>
                ))}
              </Select>
            </section>
            <section className="oh-group">
              <h3 className="oh-group-title">Основное</h3>
              <Toggle
                checked={settings.trueHandwriting}
                onChange={(value) => updateSetting("trueHandwriting", value)}
                label="Живой почерк"
              />
              {settings.trueHandwriting && (
                <>
                  <RangeControl label="Наклон" value={settings.authorSlant} min={-12} max={16} step={0.5} suffix="°"
                    onChange={(value) => updateSetting("authorSlant", value)} />
                  <RangeControl label="Ширина букв" value={settings.authorWidth} min={82} max={118} suffix="%"
                    onChange={(value) => updateSetting("authorWidth", value)} />
                  <RangeControl label="Волна строки" value={settings.authorBaseline} min={0} max={100} suffix="%"
                    onChange={(value) => updateSetting("authorBaseline", value)} />
                  <RangeControl label="Неровность" value={settings.authorRhythm} min={0} max={100} suffix="%"
                    onChange={(value) => updateSetting("authorRhythm", value)} />
                </>
              )}
            </section>
            <details className="oh-disclosure oh-fine-tuning">
              <summary>Тонкая настройка</summary>
              {settings.trueHandwriting && (
                <section className="oh-group">
                <RangeControl
                  label="Автоварианты формы букв"
                  value={settings.glyphVariation}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(value) => updateSetting("glyphVariation", value)}
                  hint="У GFont меняется геометрия петель, дуг и хвостов, а также пропорции букв. Варианты создаются автоматически из вашего начертания и сохраняются в траектории задания."
                />

                  <RangeControl
                    label="Связность"
                    value={settings.connectionStrength}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(value) => updateSetting("connectionStrength", value)}
                    hint="Частота контекстных соединений между соседними буквами."
                  />

                </section>
              )}
              {settings.trueHandwriting && (
                <section className="oh-group">
                  <h3 className="oh-group-title">Слова и строки</h3>
                  {wordControls.map(structureControl)}
                  {settings.fontType === "plotter" && <RangeControl
                    label="Живые строки"
                    value={settings.lineLife ?? 0}
                    min={0}
                    max={100}
                    suffix="%"
                    hint="Строки начинаются не ровно с одного места, слегка уходят вверх или вниз, наклон и размер букв плавно меняются от строки к строке — как у руки, а не у станка. 0 — идеально ровные строки."
                    onChange={(value) => updateSetting("lineLife", value)}
                  />}
                </section>
              )}
              {settings.trueHandwriting && (
                <section className="oh-group">
                  <h3 className="oh-group-title">Перо и чернила</h3>
                  <RangeControl
                    label="Толщина линии"
                    value={settings.penWidthMm}
                    min={0.1}
                    max={1.2}
                    step={0.01}
                    suffix=" мм"
                    disabled={settings.fontType !== "plotter"}
                    onChange={(value) => updateSetting("penWidthMm", value)}
                    hint="Толщина чернил на экране и в PDF. На бумаге она зависит от установленной ручки."
                  />
                  <RangeControl
                    label="Колебание толщины"
                    value={settings.inkVariation}
                    min={0}
                    max={50}
                    suffix="%"
                    disabled={settings.fontType !== "plotter"}
                    onChange={(value) => updateSetting("inkVariation", value)}
                    hint="Плавные изменения чернил внутри штриха на экране и в PDF. На команды плоттера не влияет."
                  />
                  <RangeControl
                    label="Изменение давления"
                    value={settings.pressureVariation}
                    min={0}
                    max={50}
                    suffix="%"
                    onChange={(value) => updateSetting("pressureVariation", value)}
                    hint="Слегка меняет толщину предпросмотра и усилие пера между штрихами."
                  />
                  <details className="oh-disclosure oh-nested-disclosure">
                    <summary>Помарки и зачёркивания</summary>
                    <RangeControl
                      label="Частота зачёркиваний"
                      value={settings.correctionChance}
                      min={0}
                      max={5}
                      step={0.1}
                      suffix="%"
                      onChange={(value) => updateSetting("correctionChance", value)}
                      hint="Вероятность естественного зачёркивания слова. Тип зачёркивания выбирается автоматически."
                    />
                  </details>
                </section>
              )}
              {settings.trueHandwriting && (
                <section className="oh-group">
                  <h3 className="oh-group-title">Усталость к концу страницы</h3>
                  <ParamHint kind="fatigue">
                    <Toggle
                      checked={settings.fatigueEnabled}
                      onChange={(value) => updateSetting("fatigueEnabled", value)}
                      label="Изменение письма по странице"
                    />
                  </ParamHint>
                  {settings.fatigueEnabled && (
                    <RangeControl
                      label="Выраженность изменения"
                      value={settings.fatigueStrength}
                      min={5}
                      max={100}
                      suffix="%"
                      onChange={(value) => updateSetting("fatigueStrength", value)}
                    />
                  )}
                </section>
              )}
              {settings.trueHandwriting && (
                <section className="oh-group">
                  <h3 className="oh-group-title">Проверка и образцы</h3>
                  <NaturalnessReport
                    report={naturalnessReport}
                    onAutofix={applyNaturalnessFix}
                  />
                  <HandwritingSamples
                    onApply={(patch) =>
                      Object.entries(patch).forEach(([key, value]) =>
                        updateSetting(key, value),
                      )
                    }
                  />
                  {plotterWorkspace?.activeLayout?.trajectoryReport?.length > 0 && (
                    <div className="oh-field">
                      <span className="oh-note">Траектории на странице</span>
                      <div className="form-audit">
                        {plotterWorkspace.activeLayout.trajectoryReport.map((r) => (
                          <span key={r.character}>
                            {r.character}: {r.distinct} форм на {r.count} букв
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
              <section className="oh-group">
                <h3 className="oh-group-title">Шрифты и зерно</h3>
                <ParamHint kind="mix">
                  <Toggle
                    checked={Boolean(settings.fontMixEnabled)}
                    onChange={(value) => {
                      updateSetting("fontMixEnabled", value);
                      if (value && !settings.fontRandomization) updateSetting("fontRandomization", 35);
                    }}
                    label="Смешивание шрифтов"
                  >
                    <small>
                      {settings.fontType === "plotter"
                        ? "К выбранному .gfont подмешиваются начертания отмеченных шрифтов: буквы в предпросмотре и в задании меняются на их формы."
                        : "У слов случайно меняется шрифт из отмеченных."}
                    </small>
                    <RangeControl
                      label="Доля замены"
                      value={settings.fontRandomization}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(value) => updateSetting("fontRandomization", value)}
                      hint="Вероятность замены. 0 — только выбранный шрифт."
                    />
                    <div className="font-pool oh-font-pool">
                      <span className="oh-note">
                        Шрифты в смешивании · {settings.fontType === "plotter" ? settings.plotterFontPool?.length || 0 : settings.fontPool?.length || 0}
                      </span>
                      <div>
                        {settings.fontType === "plotter"
                          ? BUILTIN_GFONT_OPTIONS.filter((option) => option.id !== settings.plotterFontId).map((option) => (
                              <label key={option.id}>
                                <input
                                  type="checkbox"
                                  checked={settings.plotterFontPool?.includes(option.id) || false}
                                  onChange={() =>
                                    updateSetting(
                                      "plotterFontPool",
                                      settings.plotterFontPool?.includes(option.id)
                                        ? settings.plotterFontPool.filter((item) => item !== option.id)
                                        : [...(settings.plotterFontPool || []), option.id],
                                    )
                                  }
                                />
                                <span className="plotter-font-name">{option.label}</span>
                              </label>
                            ))
                          : fonts.map((font) => (
                              <label key={font.family}>
                                <input
                                  type="checkbox"
                                  checked={settings.fontPool?.includes(font.family) || false}
                                  onChange={() => togglePoolFont(font.family)}
                                />
                                <span style={{ fontFamily: `'${font.family}'` }}>{font.name}</span>
                              </label>
                            ))}
                      </div>
                    </div>
                  </Toggle>
                </ParamHint>
                <label className="field seed-field">
                  <span>Зерно случайности</span>
                  <span>
                    <input
                      type="number"
                      value={settings.seed}
                      onChange={(event) =>
                        updateSetting("seed", Number(event.target.value))
                      }
                    />
                    <button
                      type="button"
                      aria-label="Создать новое зерно случайности"
                      title="Создать новое зерно случайности"
                      onClick={() =>
                        updateSetting("seed", Math.floor(Math.random() * 999999))
                      }
                    >
                      ↻
                    </button>
                  </span>
                </label>
              </section>
            </details>
          </>
        )}
        <section className="settings-reset">
          <div>
            <strong>Сброс настроек</strong>
            <small>Вернёт шрифт, лист, интервалы и параметры почерка к значениям по умолчанию. Текст документа и пресеты не затрагиваются.</small>
          </div>
          <button className="oh-button is-danger-outline" type="button" onClick={confirmReset}>
            <Icon name="reset" />
            <span>Сбросить настройки документа</span>
          </button>
        </section>
      </div>
    </aside>
  );
}
