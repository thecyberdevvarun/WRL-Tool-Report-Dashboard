/**
 * LineShiftBreaks.jsx — Production › Settings › Line Shift & Breaks.
 *
 * Per-stage, per-line shift and break timings for the assembly lines (Freezer,
 * Chocolate, Visi Cooler, SUS). Separate from the IoT Shift Master: each
 * line runs its own shifts and has its own lunch/dinner/tea breaks. The
 * Line Hourly Report uses these to compute UPH against the time actually
 * available (time passed inside shifts, minus breaks).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import {
  Clock,
  Coffee,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Loader2,
  Timer,
  Factory,
  Truck,
  Wind,
  Settings,
} from "lucide-react";
import { baseURL } from "../../../assets/assets.js";
import {
  SCHEDULE_STAGES,
  minutesPerDay,
  windowMins,
} from "../../../utils/lineSchedule.js";

const API = `${baseURL}prod/line-schedule`;

const STAGE_ICONS = {
  final_line: Factory,
  final_loading: Truck,
  post_Foaming: Wind,
  Foaming: Settings,
};

const fmtMins = (m) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (!h) return `${mm}m`;
  return mm ? `${h}h ${mm}m` : `${h}h`;
};

const timeInput =
  "border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 w-24";

// -- Inline add/edit row ---------------------------------------------------------
const EntryForm = ({ initial, onSave, onCancel, saving, placeholder }) => {
  const [form, setForm] = useState(
    initial || { name: "", startTime: "", endTime: "" },
  );
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.startTime || !form.endTime) {
      toast.error("Name, start and end time are required.");
      return;
    }
    if (form.startTime === form.endTime) {
      toast.error("Start and end time cannot be the same.");
      return;
    }
    onSave(form);
  };

  return (
    <tr className="bg-blue-50/50">
      <td className="px-2 py-1.5">
        <input
          autoFocus
          value={form.name}
          onChange={set("name")}
          placeholder={placeholder}
          maxLength={100}
          className="border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 w-full"
        />
      </td>
      <td className="px-2 py-1.5">
        <input type="time" value={form.startTime} onChange={set("startTime")} className={timeInput} />
      </td>
      <td className="px-2 py-1.5">
        <input type="time" value={form.endTime} onChange={set("endTime")} className={timeInput} />
      </td>
      <td className="px-2 py-1.5 text-xs text-slate-400 font-mono">
        {form.startTime && form.endTime && form.startTime !== form.endTime
          ? fmtMins(windowMins(form.startTime, form.endTime))
          : "—"}
      </td>
      <td className="px-2 py-1.5" colSpan={2}>
        <div className="flex items-center justify-end gap-1">
          <button
            onClick={submit}
            disabled={saving}
            title="Save"
            className="p-1.5 rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={onCancel}
            title="Cancel"
            className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
};

// -- One section (Shifts or Breaks) of a line card ------------------------------
const EntrySection = ({ line, type, entries, onCreate, onUpdate, onDelete, busyId }) => {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const isShift = type === "Shift";
  const Icon = isShift ? Clock : Coffee;

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <Icon className={`w-3.5 h-3.5 ${isShift ? "text-blue-500" : "text-amber-500"}`} />
          {isShift ? "Shifts" : "Breaks"}
        </div>
        {!adding && (
          <button
            onClick={() => {
              setAdding(true);
              setEditingId(null);
            }}
            className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add {isShift ? "shift" : "break"}
          </button>
        )}
      </div>

      <table className="w-full text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
            <th className="text-left font-semibold px-2 py-1">Name</th>
            <th className="text-left font-semibold px-2 py-1">Start</th>
            <th className="text-left font-semibold px-2 py-1">End</th>
            <th className="text-left font-semibold px-2 py-1">Duration</th>
            <th className="text-center font-semibold px-2 py-1">Active</th>
            <th className="px-2 py-1" />
          </tr>
        </thead>
        <tbody>
          {entries.map((e) =>
            editingId === e.id ? (
              <EntryForm
                key={e.id}
                initial={{ name: e.name, startTime: e.startTime, endTime: e.endTime }}
                saving={busyId === e.id}
                onCancel={() => setEditingId(null)}
                onSave={async (f) => {
                  if (await onUpdate(e, f)) setEditingId(null);
                }}
              />
            ) : (
              <tr key={e.id} className={`border-b border-slate-50 ${e.status ? "" : "opacity-50"}`}>
                <td className="px-2 py-1.5 font-medium text-slate-700">{e.name}</td>
                <td className="px-2 py-1.5 font-mono text-slate-600">{e.startTime}</td>
                <td className="px-2 py-1.5 font-mono text-slate-600">
                  {e.endTime}
                  {e.endTime <= e.startTime && (
                    <span className="ml-1 text-[9px] text-violet-500 font-sans">+1d</span>
                  )}
                </td>
                <td className="px-2 py-1.5 font-mono text-slate-500">
                  {fmtMins(windowMins(e.startTime, e.endTime))}
                </td>
                <td className="px-2 py-1.5 text-center">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!!e.status}
                    disabled={busyId === e.id}
                    onClick={() => onUpdate(e, { status: !e.status })}
                    className={`relative w-7 h-4 rounded-full transition-colors cursor-pointer ${e.status ? "bg-emerald-500" : "bg-slate-300"}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform ${e.status ? "translate-x-3" : ""}`}
                    />
                  </button>
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      onClick={() => {
                        setEditingId(e.id);
                        setAdding(false);
                      }}
                      title="Edit"
                      className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onDelete(e)}
                      disabled={busyId === e.id}
                      title="Delete"
                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ),
          )}
          {adding && (
            <EntryForm
              placeholder={isShift ? "e.g. Shift 1" : "e.g. Lunch"}
              saving={busyId === `new-${line}-${type}`}
              onCancel={() => setAdding(false)}
              onSave={async (f) => {
                if (await onCreate(line, type, f)) setAdding(false);
              }}
            />
          )}
          {!entries.length && !adding && (
            <tr>
              <td colSpan={6} className="px-2 py-3 text-center text-[11px] text-slate-400">
                {isShift
                  ? "No shifts — the line is treated as running all day."
                  : "No breaks configured."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

// -- Page ------------------------------------------------------------------------
const LineShiftBreaks = () => {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [stage, setStage] = useState(SCHEDULE_STAGES[0].value);
  const { label: stageLabel, lines } = SCHEDULE_STAGES.find(
    (s) => s.value === stage,
  );

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(API);
      setEntries(data?.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load schedule.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byLine = useMemo(() => {
    const map = {};
    for (const e of entries)
      if (e.stage === stage) (map[e.lineName] ||= []).push(e);
    for (const l of Object.keys(map))
      map[l].sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [entries, stage]);

  const onCreate = async (lineName, entryType, f) => {
    setBusyId(`new-${lineName}-${entryType}`);
    try {
      await axios.post(API, { stage, lineName, entryType, ...f, status: true });
      toast.success(`${entryType} added to ${lineName} (${stageLabel}).`);
      await load();
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to save.");
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const onUpdate = async (entry, changes) => {
    setBusyId(entry.id);
    try {
      await axios.put(`${API}/${entry.id}`, {
        stage: entry.stage,
        lineName: entry.lineName,
        entryType: entry.entryType,
        name: entry.name,
        startTime: entry.startTime,
        endTime: entry.endTime,
        status: !!entry.status,
        ...changes,
      });
      await load();
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update.");
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (entry) => {
    if (!window.confirm(`Delete ${entry.entryType.toLowerCase()} "${entry.name}" from ${entry.lineName} (${stageLabel})?`))
      return;
    setBusyId(entry.id);
    try {
      await axios.delete(`${API}/${entry.id}`);
      toast.success("Deleted.");
      await load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      <div className="shrink-0 bg-white border-b border-slate-200 px-5 py-3 shadow-sm">
        <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
          Line Shift &amp; Breaks
        </h1>
        <p className="text-[11px] text-slate-400">
          Shift and break timings for each production line, set separately for
          each stage. The Line Hourly Report uses them to calculate UPH from the time actually available.
        </p>
        <div className="mt-2.5 flex w-fit gap-1 bg-slate-100 rounded-xl p-1">
          {SCHEDULE_STAGES.map(({ value, label }) => {
            const Icon = STAGE_ICONS[value];
            return (
              <button
                key={value}
                onClick={() => setStage(value)}
                aria-pressed={stage === value}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  stage === value
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-500 hover:text-slate-700 hover:bg-white/70"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {lines.map((line) => {
              const lineEntries = byLine[line] || [];
              const perDay = minutesPerDay(lineEntries);
              return (
                <div key={`${stage}-${line}`} className="bg-white rounded-xl border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
                    <span className="text-sm font-bold text-slate-700">{line}</span>
                    <span
                      className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2.5 py-1 rounded-full"
                      title="Production time in a full day: shift time minus breaks"
                    >
                      <Timer className="w-3 h-3" /> {fmtMins(perDay)} available / day
                    </span>
                  </div>
                  <div className="p-4 space-y-4">
                    {["Shift", "Break"].map((type) => (
                      <EntrySection
                        key={type}
                        line={line}
                        type={type}
                        entries={lineEntries.filter((e) => e.entryType === type)}
                        onCreate={onCreate}
                        onUpdate={onUpdate}
                        onDelete={onDelete}
                        busyId={busyId}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default LineShiftBreaks;
