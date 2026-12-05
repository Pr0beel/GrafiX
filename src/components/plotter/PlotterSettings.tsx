import { useRef, useState } from "react";
import JogPad from "./JogPad";
import PlotterVisualizer from "./PlotterVisualizer";
import ParamHint from "./ParamHint";
import { emitPlotterMotion } from "./motionEvents";
import MenuButton from "../shell/MenuButton";
import Toggle from "../settings/controls/Toggle";
import { downloadFile } from "../../lib/files";
import {
  PLOTTER_DEVICE_PRESETS,
  safeProfileFilename,
  serializePlotterProfile,
} from "../../plotter/profiles";
import PlotterCalibrationWizard from "./PlotterCalibrationWizard";
import MachineMonitor from "./MachineMonitor";
import PenCalibrationSheet from './PenCalibrationSheet';
import SpreadHeightCalibration from "./SpreadHeightCalibration";
import VirtualPlotterPanel from './VirtualPlotterPanel';
import { Select } from "../../components/ui/Select";
import PortPicker from "./PortPicker";
import { scrollWithin } from "../../lib/scrollWithin";
import { isNativeShell } from "../../hooks/useSerialPorts";

function Help({ children }: { children: string }) {
  return (
    <span className="plotter-help" tabIndex={0} aria-label={children}>
      ?<span role="tooltip">{children}</span>
    </span>
  );
}

function Caption({
  children,
  help,
}: {
  children: React.ReactNode;
  help: string;
}) {
  return (
    <span className="plotter-caption">
      {children}
      <Help>{help}</Help>
    </span>
  );
}

export default function PlotterSettings({ workspace, penControls, tab = "control" }: { workspace: any; penControls: React.ReactNode; tab?: "control" | "params" | "calibration" }) {
  const profileInputRef = useRef(null);
  const [manualCommand, setManualCommand] = useState("");
  const [presetId, setPresetId] = useState("");
  const { enabled, config, connected, running, plotter, calibrationActive } =
    workspace;
  const locked = !enabled || running || calibrationActive || plotter.operationBusy || plotter.status === "connecting";
  const number = (key, min, max) => (event) =>
    workspace.boundedConfig(key, event.target.value, min, max);
  const createProfile = () => {
    const name = window
      .prompt("Название нового профиля:", "Мой плоттер")
      ?.trim();
    if (name) workspace.createDeviceProfile(name);
  };
  const renameProfile = () => {
    const name = window
      .prompt("Новое название профиля:", workspace.activeProfile.name)
      ?.trim();
    if (name) workspace.renameDeviceProfile(workspace.activeProfile.id, name);
  };
  const duplicateProfile = () => {
    const name = window
      .prompt("Название копии:", `${workspace.activeProfile.name} — копия`)
      ?.trim();
    if (name)
      workspace.duplicateDeviceProfile(workspace.activeProfile.id, name);
  };
  const deleteProfile = () => {
    if (window.confirm(`Удалить профиль «${workspace.activeProfile.name}»?`))
      workspace.deleteDeviceProfile(workspace.activeProfile.id);
  };
  const exportProfile = () => {
    downloadFile(
      safeProfileFilename(workspace.activeProfile.name),
      serializePlotterProfile(workspace.activeProfile),
      "application/json;charset=utf-8",
    );
  };
  const importProfile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await workspace.importDeviceProfile(file);
    } catch (reason) {
      window.alert(
        reason instanceof Error
          ? reason.message
          : "Не удалось импортировать профиль.",
      );
    }
    event.target.value = "";
  };

  return (
    <div
      className={`integrated-plotter-settings ${enabled ? "enabled" : "disabled"}`}
    >
      {tab === "control" && (
        <div className="device-cols">
          <div className="device-col">
        <section className="device-connection-card device-card" id="device-connection" aria-labelledby="device-connection-title">
          <div className="device-card-head">
            <h2 id="device-connection-title">Подключение</h2>
            <span className={`device-status-pill${connected ? " is-on" : plotter.status === "connecting" ? " is-busy" : ""}`} role="status">
              {connected ? "Подключён" : plotter.status === "connecting" ? "Подключение…" : "Не подключён"}
            </span>
          </div>
          <MachineMonitor workspace={workspace} compact />
          <fieldset disabled={locked}>
          <div className="device-connection-fields settings-content">
            <label className="field">
              <Caption help="USB и Bluetooth используют системный последовательный порт. TCP подключается к сетевому модулю плоттера по адресу и порту. Виртуальный плоттер работает без устройства: на нём можно настроить перо и посмотреть, как ляжет запись.">
                Транспорт
              </Caption>
              <Select
                value={config.connectionType}
                disabled={connected}
                onChange={(event) =>
                  workspace.changeTransport(event.target.value)
                }
              >
                <option value="serial">USB / Bluetooth Serial</option>
                <option value="network">Wi‑Fi / TCP</option>
                <option value="virtual">Виртуальный плоттер</option>
              </Select>
            </label>
            {config.connectionType === "serial" && <PortPicker workspace={workspace} />}
            <div className="plotter-row two">
              <label className="field">
                <Caption help="Тип прошивки платы определяет команды подключения и движения.">
                  Прошивка
                </Caption>
                <Select
                  value={config.profile}
                  disabled={connected}
                  onChange={(event) =>
                    workspace.changeProfile(event.target.value)
                  }
                >
                  <option value="grbl">GRBL</option>
                  <option value="marlin">Marlin</option>
                  <option value="ebb">EBB / DrawCore</option>
                </Select>
              </label>
              {config.connectionType === "virtual" ? null : config.connectionType === "serial" ? (
                <label className="field">
                  <Caption help="Скорость обмена с платой. Обычно используется 115200. При неверном значении порт отвечает мусором или молчит.">
                    Скорость порта
                  </Caption>
                  <Select
                    value={config.baudRate}
                    disabled={connected}
                    onChange={(event) =>
                      workspace.updateConfig(
                        "baudRate",
                        Number(event.target.value),
                      )
                    }
                  >
                    <option>9600</option>
                    <option>115200</option>
                    <option>250000</option>
                  </Select>
                </label>
              ) : (
                <label className="field">
                  <Caption help="TCP-порт из сетевых настроек контроллера KDraw.">
                    TCP-порт
                  </Caption>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={config.networkPort || ""}
                    disabled={connected}
                    onChange={number("networkPort", 1, 65535)}
                  />
                </label>
              )}
            </div>
            {config.connectionType === "network" && (
              <label className="field">
                <Caption help="IPv4, IPv6 или локальное имя сетевого модуля без http://.">
                  IP / хост плоттера
                </Caption>
                <input
                  className="plotter-network-host"
                  type="text"
                  maxLength={253}
                  placeholder="192.168.4.1"
                  value={config.networkHost}
                  disabled={connected}
                  onChange={(event) =>
                    workspace.updateConfig("networkHost", event.target.value)
                  }
                />
              </label>
            )}
            {config.connectionType === "serial" && (
            <details className="device-subsection plotter-port-advanced">
              <summary>Расширенные параметры порта</summary>
              <div className="plotter-row two">
                <label className="field">
                  <span>Биты данных</span>
                  <Select
                    value={config.dataBits}
                    disabled={connected}
                    onChange={(event) =>
                      workspace.updateConfig(
                        "dataBits",
                        Number(event.target.value),
                      )
                    }
                  >
                    <option value="8">8</option>
                    <option value="7">7</option>
                  </Select>
                </label>
                <label className="field">
                  <span>Стоп-биты</span>
                  <Select
                    value={config.stopBits}
                    disabled={connected}
                    onChange={(event) =>
                      workspace.updateConfig(
                        "stopBits",
                        Number(event.target.value),
                      )
                    }
                  >
                    <option value="1">1</option>
                    <option value="2">2</option>
                  </Select>
                </label>
              </div>
              <div className="plotter-row two">
                <label className="field">
                  <span>Чётность</span>
                  <Select
                    value={config.parity}
                    disabled={connected}
                    onChange={(event) =>
                      workspace.updateConfig("parity", event.target.value)
                    }
                  >
                    <option value="none">Нет</option>
                    <option value="even">Чётная</option>
                    <option value="odd">Нечётная</option>
                  </Select>
                </label>
                <label className="field">
                  <span>Управление потоком</span>
                  <Select
                    value={config.flowControl}
                    disabled={connected}
                    onChange={(event) =>
                      workspace.updateConfig(
                        "flowControl",
                        event.target.value,
                      )
                    }
                  >
                    <option value="none">Нет</option>
                    <option value="hardware">RTS/CTS</option>
                  </Select>
                </label>
              </div>
              <label className="field">
                <Caption help="Сколько ждать ответа контроллера на одну команду перед остановкой задания.">
                  Тайм-аут ответа, мс
                </Caption>
                <input
                  type="number"
                  min="1000"
                  max="60000"
                  step="500"
                  value={config.connectionTimeoutMs}
                  disabled={connected}
                  onChange={number("connectionTimeoutMs", 1000, 60000)}
                />
              </label>
            </details>
            )}
            {!connected ? (
              <button
                className="oh-button settings-wide-button"
                type="button"
                disabled={
                  !enabled ||
                  (!plotter.supported && config.connectionType !== "virtual") ||
                  (isNativeShell() && config.connectionType === "serial" && !config.serialPortPath) ||
                  (config.connectionType === "virtual" && (config.profile !== "grbl" || config.penMode !== "stepper")) ||
                  plotter.status === "connecting" ||
                  (config.connectionType === "network" &&
                    (!plotter.networkSupported ||
                      !config.networkHost ||
                      !config.networkPort))
                }
                onClick={workspace.connect}
              >
                {plotter.status === "connecting" ? "Проверка связи…" : config.connectionType === "virtual"
                  ? "Включить виртуальный плоттер"
                  : config.connectionType === "network"
                  ? "Подключиться по TCP"
                  : isNativeShell() ? "Подключиться к порту" : "Выбрать USB / Bluetooth-порт"}
              </button>
            ) : (
              <button
                className="oh-button settings-wide-button"
                type="button"
                onClick={workspace.forceDisconnect}
              >
                Отключить
              </button>
            )}
            {plotter.status === "connecting" && (
              <button className="button settings-wide-button" type="button" onClick={workspace.forceDisconnect}>
                Отключить
              </button>
            )}
            {config.connectionType === "virtual" && (config.profile !== "grbl" || config.penMode !== "stepper") && (
              <p className="plotter-warning">
                Виртуальный плоттер повторяет GRBL с шаговым подъёмом пера по оси Z: команды сервопривода и лазера он не
                исполняет, и лист останется пустым.{" "}
                {!connected && (
                  <button className="oh-link-button" type="button" onClick={() => workspace.changeTransport("virtual")}>
                    Переключить на GRBL и шаговый подъём
                  </button>
                )}
              </p>
            )}
            {!plotter.supported && config.connectionType !== "virtual" && (
              <p className="plotter-warning">
                В браузере Web Serial работает в Chrome/Edge на localhost или
                HTTPS. В приложении доступны также системные Bluetooth COM-порты.
              </p>
            )}
            {config.connectionType === "network" &&
              !plotter.networkSupported && (
                <p className="plotter-warning">
                  Браузер не разрешает прямой TCP-доступ. Wi‑Fi-подключение
                  работает в приложениях GrafiX для macOS и Windows.
                </p>
              )}
          </div>
          </fieldset>
        </section>
        {config.connectionType === "virtual" && <VirtualPlotterPanel workspace={workspace} />}
        <section className="device-card" aria-label="Перо">
          <h2>Перо</h2>
          <div className="oh-button-row">
            <button type="button" data-plotter-motion="" className="oh-button" title={connected ? undefined : "Подключите плоттер, чтобы управлять пером"} disabled={connected && (running || plotter.operationBusy || workspace.emergencyStopped)} onClick={() => { emitPlotterMotion({ type: "pen", down: false }); if (connected) workspace.pen(true); }}>Поднять перо</button>
            <button type="button" data-plotter-motion="" className="oh-button" disabled={connected && (running || plotter.operationBusy || workspace.emergencyStopped)} onClick={() => { emitPlotterMotion({ type: "pen", down: true }); if (connected) workspace.pen(false); }}>Опустить перо</button>
          </div>
        </section>
          </div>
          <fieldset className="device-col" disabled={locked}>
          <section className="device-card" id="device-placement" aria-labelledby="device-placement-title">
            <h2 id="device-placement-title">Положение на листе</h2>
            {config.profile === "grbl" && <p className="plotter-note">
              {workspace.originConfirmed ? "Стрелки ограничены выбранной рабочей областью относительно начала листа." : "Пока начало листа не задано, стрелки двигают механизм на выбранный шаг без проверки границ."}
            </p>}
            {workspace.originConfirmed && <button className="text-button" type="button"
              disabled={running || calibrationActive || workspace.busy || plotter.operationBusy}
              onClick={workspace.clearSheetOrigin}>Переставить начало листа</button>}
            <PlotterVisualizer workspace={workspace} />
            <JogPad workspace={workspace} disabled={calibrationActive} showPen={false} />
            <div className="plotter-actions compact-actions device-action-row">
              <button
                className="oh-button"
                type="button"
                title={connected ? "Запомнить текущее положение каретки как левый верхний угол листа" : "Подключите плоттер, чтобы использовать эту команду"}
                disabled={!connected || running || plotter.operationBusy || workspace.busy || workspace.emergencyStopped || config.profile === "ebb"}
                data-plotter-motion="" onClick={workspace.setOrigin}
              >
                Начало листа
              </button>
              <button
                className="oh-button"
                type="button"
                title={connected ? "Отправить каретку в домашнюю позицию (концевики)" : "Подключите плоттер, чтобы использовать эту команду"}
                disabled={!connected || running || plotter.operationBusy || workspace.busy || workspace.emergencyStopped || config.profile === "ebb"}
                data-plotter-motion="" onClick={() => { emitPlotterMotion({ type: "home" }); workspace.home(); }}
              >
                Домой
              </button>
              <button
                className="oh-button"
                type="button"
                title={connected ? "Вернуть каретку к заданному началу листа" : "Подключите плоттер, чтобы использовать эту команду"}
                disabled={!connected || running || plotter.operationBusy || workspace.busy || workspace.emergencyStopped || config.profile === "ebb"}
                onClick={workspace.returnToOrigin}
              >
                К началу
              </button>
            </div>
            <form
              className="plotter-command-line"
              onSubmit={async (event) => {
                event.preventDefault();
                if (await workspace.sendManualCommand(manualCommand))
                  setManualCommand("");
              }}
            >
              <label className="field">
                <Caption help="Одна низкоуровневая команда контроллеру. Ответ появится в едином журнале порта снизу.">
                  Консоль G-code
                </Caption>
                <input
                  type="text"
                  maxLength={256}
                  placeholder={config.profile === "grbl" ? "$I" : "M115"}
                  value={manualCommand}
                  disabled={!connected || running}
                  onChange={(event) => setManualCommand(event.target.value)}
                />
              </label>
              <button
                className="oh-button"
                type="submit"
                disabled={!connected || running || !manualCommand.trim()}
              >
                Отправить
              </button>
            </form>
          </section>
          </fieldset>
        </div>
      )}
      {tab === "params" && (
        <div className="device-params">
          <nav className="device-toc" aria-label="Разделы параметров">
            {[
              ["device-pen", "Перо"],
              ["device-profile", "Профиль"],
              ["device-axes", "Оси и область"],
              ["device-motion", "Скорость и траектория"],
              ["device-timing", "Паузы и интервалы"],
              ["device-gcode", "Команды G-code"],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(event) => {
                  event.preventDefault();
                  scrollWithin(document.getElementById(id));
                }}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="device-params-col">
            {penControls}
            <section className="device-card" id="device-profile" aria-labelledby="device-profile-title">
              <h2 id="device-profile-title">Профиль устройства</h2>
              <div className="plotter-profile-row">
                <Select
                  aria-label="Активный профиль"
                  value={workspace.activeProfile.id}
                  disabled={connected || running}
                  onChange={(event) => workspace.selectDeviceProfile(event.target.value)}
                >
                  {workspace.profileStore.profiles.map((profile) => (
                    <option value={profile.id} key={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </Select>
                <MenuButton
                  iconOnly
                  icon="more"
                  label="Действия с профилем"
                  align="end"
                  items={[
                    { label: "Новый", onSelect: createProfile, disabled: connected || running },
                    { label: "Переименовать", onSelect: renameProfile, disabled: connected || running },
                    { label: "Дублировать", onSelect: duplicateProfile, disabled: connected || running },
                    { label: "Экспорт", onSelect: exportProfile },
                    { label: "Импорт…", onSelect: () => profileInputRef.current?.click(), disabled: connected || running },
                    { label: "Удалить", onSelect: deleteProfile, danger: true, disabled: connected || running || workspace.profileStore.profiles.length < 2 },
                  ]}
                />
              </div>
              <div className="plotter-profile-meta">
                {workspace.activeProfile.calibratedAt
                  ? `Калибровка сохранена: ${new Date(workspace.activeProfile.calibratedAt).toLocaleString("ru-RU")}`
                  : "Калибровка ещё не завершена"}
              </div>
              <div className="field">
                <Caption help="Готовые локальные параметры, восстановленные из KDraw. Применение заменит механику и координаты активного профиля.">
                  Готовая совместимость
                </Caption>
                <div className="device-apply-row">
                  <Select
                    aria-label="Готовый профиль совместимости"
                    value={presetId}
                    disabled={connected || running}
                    onChange={(event) => setPresetId(event.target.value)}
                  >
                    <option value="" disabled>
                      Выберите профиль…
                    </option>
                    {PLOTTER_DEVICE_PRESETS.map((preset) => (
                      <option value={preset.id} key={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    className="oh-button"
                    disabled={!presetId || connected || running}
                    onClick={() => {
                      const preset = PLOTTER_DEVICE_PRESETS.find((item) => item.id === presetId);
                      if (!preset) return;
                      if (window.confirm(`Применить «${preset.name}»? Механика и координаты профиля «${workspace.activeProfile.name}» будут перезаписаны.`)) {
                        workspace.applyDevicePreset(preset.id);
                        setPresetId("");
                      }
                    }}
                  >
                    Применить
                  </button>
                </div>
              </div>
              <input
                ref={profileInputRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={importProfile}
              />
            </section>
            <fieldset className="device-fieldset" disabled={locked}>
              <section className="device-card" id="device-axes" aria-labelledby="device-axes-title">
                <h2 id="device-axes-title">Оси и рабочая область</h2>
                <label className="field">
                  <Caption help="Физический угол рабочей области, где вы устанавливаете ноль листа. Выбор угла не меняет направления ручных стрелок.">
                    Нулевая точка листа
                  </Caption>
                  <Select
                    value={config.startPosition}
                    disabled={running}
                    onChange={(event) =>
                      workspace.updateConfig("startPosition", event.target.value)
                    }
                  >
                    <option value="left-top">Слева сверху</option>
                    <option value="right-top">Справа сверху</option>
                    <option value="left-bottom">Слева снизу</option>
                    <option value="right-bottom">Справа снизу</option>
                  </Select>
                </label>
                <ParamHint kind="axes">
                  <Toggle
                    checked={Boolean(config.swapAxes)}
                    onChange={(value) => workspace.updateConfig("swapAxes", value)}
                    label="Поменять X и Y местами"
                  >
                    <small>Используйте, если движение X физически идёт по высоте.</small>
                  </Toggle>
                </ParamHint>
                <Toggle
                  checked={Boolean(config.invertX)}
                  onChange={(value) => workspace.updateConfig("invertX", value)}
                  label="Инвертировать X"
                />
                <Toggle
                  checked={Boolean(config.invertY)}
                  onChange={(value) => workspace.updateConfig("invertY", value)}
                  label="Инвертировать Y"
                />
                <Toggle
                  checked={Boolean(config.returnToOrigin)}
                  onChange={(value) => workspace.updateConfig("returnToOrigin", value)}
                  label="Возвращаться в ноль после задания"
                />
                <div className="plotter-row two">
                  <label className="field">
                    <Caption help="Измеренная ширина области от выбранного угла нуля. Не подставляйте размер всего станка, если ноль установлен посередине.">
                      Рабочая ширина, мм
                    </Caption>
                    <input type="number" min="20" max="2000" step="0.1" value={config.workAreaWidth} onChange={number("workAreaWidth", 20, 2000)} />
                  </label>
                  <label className="field">
                    <Caption help="Физическая высота безопасной рабочей области. Значение должно помещаться в пределы механики.">
                      Рабочая высота, мм
                    </Caption>
                    <input type="number" min="20" max="2000" step="0.1" value={config.workAreaHeight} onChange={number("workAreaHeight", 20, 2000)} />
                  </label>
                </div>
                <label className="field">
                  <Caption help="Короткое движение на этапе проверки направлений. Для первого запуска оставьте 1 мм или меньше.">
                    Шаг калибровки, мм
                  </Caption>
                  <input type="number" min="0.1" max="5" step="0.1" value={config.calibrationStep} onChange={number("calibrationStep", 0.1, 5)} />
                </label>
              </section>
              <section className="device-card" id="device-motion" aria-labelledby="device-motion-title">
                <h2 id="device-motion-title">Скорость и траектория</h2>
                <div className="plotter-row two">
                  <label className="field">
                    <Caption help="Начните с 500–1500 мм/мин. Высокая скорость вызывает пропуски шагов и рваные линии.">
                      Рисование, мм/мин
                    </Caption>
                    <input type="number" min="1" max="10000" value={config.feedRate} onChange={number("feedRate", 1, 10000)} />
                  </label>
                  <ParamHint kind="speed">
                    <label className="field">
                      <Caption help="Скорость движения с поднятым пером. Слишком большое значение может привести к удару о раму.">
                        Холостой ход, мм/мин
                      </Caption>
                      <input type="number" min="1" max="10000" value={config.jogSpeed} onChange={number("jogSpeed", 1, 10000)} />
                    </label>
                  </ParamHint>
                </div>
                <Toggle
                  checked={config.compactPaths !== false}
                  onChange={(value) => workspace.updateConfig("compactPaths", value)}
                  label="Убирать микрообрывы траектории"
                >
                  <small>Убирает лишние точки с отклонением до 0,02 мм. Меньше команд и остановок на микросегментах; скорость моторов и задержки пера сохраняются.</small>
                </Toggle>
                <Toggle
                  checked={config.penLeadIn !== false}
                  onChange={(value) => workspace.updateConfig("penLeadIn", value)}
                  label="Плавно начинать штрих"
                >
                  <small>Первые 0,8 мм каждого штриха перо идёт медленнее, чтобы шарик успел провернуться: без клякс и пропусков в начале линии.</small>
                </Toggle>
                <Toggle
                  checked={config.cornerSlowdown !== false}
                  onChange={(value) => workspace.updateConfig("cornerSlowdown", value)}
                  label="Замедляться на изгибах"
                >
                  <small>На острых углах и тугих петлях скорость снижается до 45%, держатель пера не раскачивается и буквы не дрожат.</small>
                </Toggle>
                <Toggle
                  checked={Boolean(config.optimizePath)}
                  onChange={(value) => workspace.updateConfig("optimizePath", value)}
                  label="Оптимизировать траекторию"
                >
                  <small>
                    Сокращает холостой путь в пределах соседних штрихов и строк. Геометрия текста не меняется; направление отдельных штрихов может быть развёрнуто.
                  </small>
                </Toggle>
              </section>
              <section className="device-card" id="device-timing" aria-labelledby="device-timing-title">
                <h2 id="device-timing-title">Паузы и интервалы</h2>
                <div className="plotter-row two">
                  <label className="field">
                    <Caption help="Пауза после подъёма, прежде чем каретка начнёт холостой ход.">
                      После подъёма, сек.
                    </Caption>
                    <input type="number" min="0" max="10" step="0.05" value={config.penUpDelay} onChange={number("penUpDelay", 0, 10)} />
                  </label>
                  <label className="field">
                    <Caption help="Пауза после опускания, чтобы перо успело коснуться бумаги до начала линии.">
                      После опускания, сек.
                    </Caption>
                    <input type="number" min="0" max="10" step="0.05" value={config.penDownDelay} onChange={number("penDownDelay", 0, 10)} />
                  </label>
                </div>
                <label className="field">
                  <Caption help="Дополнительное расстояние между символами. Большое значение вытеснит текст за границы листа.">
                    Межбуквенно, мм
                  </Caption>
                  <input type="number" min="0" max="20" step="0.1" value={config.letterSpacing} onChange={number("letterSpacing", 0, 20)} />
                </label>
              </section>
              <section className="device-card" id="device-gcode" aria-labelledby="device-gcode-title">
                <h2 id="device-gcode-title">Команды до и после задания</h2>
                <p className="plotter-warning">
                  Эти строки отправляются контроллеру без изменения. Используйте только известный вам G-code и по одной команде на строку.
                </p>
                <label className="field">
                  <span>Перед заданием</span>
                  <textarea rows={3} maxLength={8192} value={config.customStartGcode} onChange={(event) => workspace.updateConfig("customStartGcode", event.target.value)} />
                </label>
                <label className="field">
                  <span>После задания</span>
                  <textarea rows={3} maxLength={8192} value={config.customEndGcode} onChange={(event) => workspace.updateConfig("customEndGcode", event.target.value)} />
                </label>
              </section>
            </fieldset>
          </div>
        </div>
      )}
      {tab === "calibration" && (
        <fieldset className="device-cols device-cols-single device-fieldset" disabled={locked}>
          <section className="device-card device-calibrate-bar" id="device-calibration" aria-labelledby="device-calibration-title">
            <div>
              <h2 id="device-calibration-title">Калибровка устройства</h2>
              <div className="plotter-profile-meta">
                {workspace.activeProfile.calibratedAt
                  ? `Сохранена: ${new Date(workspace.activeProfile.calibratedAt).toLocaleString("ru-RU")}`
                  : "Ещё не завершена"}
              </div>
            </div>
            <button
              className="oh-button is-primary"
              type="button"
              title={connected ? undefined : "Подключите плоттер, чтобы начать калибровку"}
              disabled={!enabled || running || workspace.emergencyStopped}
              onClick={workspace.startCalibration}
            >
              Калибровать
            </button>
          </section>
          <PenCalibrationSheet workspace={workspace} />
          <SpreadHeightCalibration workspace={workspace} />
        </fieldset>
      )}
      {calibrationActive && <PlotterCalibrationWizard workspace={workspace} />}
    </div>
  );
}
