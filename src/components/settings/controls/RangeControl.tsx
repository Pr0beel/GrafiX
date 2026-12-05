import { useId } from "react";
import LiquidRange from "../../controls/LiquidRange";
import ParamHint, { HINT_BY_LABEL } from "../../plotter/ParamHint";

interface RangeControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  hint?: string;
  disabled?: boolean;
}

export default function RangeControl({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  onChange,
  hint,
  disabled = false,
}: RangeControlProps) {
  const inputId = useId();
  const hintId = hint ? `${inputId}-hint` : undefined;

  const animation = HINT_BY_LABEL[label];
  const control = (
    <div className={`range-control ${disabled ? "is-disabled" : ""}`}>
      <span className="control-heading">
        <label className="control-label" htmlFor={inputId}>
          <span className="control-label-text">{label}</span>
        </label>
        {hint && (
          <span
            id={hintId}
            className="setting-help"
            tabIndex={0}
            title={hint}
            aria-label={hint}
          >
            i
          </span>
        )}
        <output htmlFor={inputId}>
          {value}
          {suffix}
        </output>
      </span>
      <LiquidRange
        id={inputId}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-describedby={hintId}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
  return animation ? <ParamHint kind={animation}>{control}</ParamHint> : control;
}
