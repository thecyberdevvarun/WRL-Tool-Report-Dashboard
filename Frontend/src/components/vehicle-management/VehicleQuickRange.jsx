const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const shift = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

const RANGES = {
  today: () => [today(), today()],
  yesterday: () => [shift(today(), -1), shift(today(), -1)],
  month: () => [`${today().slice(0, 8)}01`, today()],
};
const BUTTONS = [["today", "Today", "bg-emerald-600 hover:bg-emerald-700"], ["yesterday", "Yesterday", "bg-amber-500 hover:bg-amber-600"], ["month", "This Month", "bg-indigo-600 hover:bg-indigo-700"]];

// Today / Yesterday / This Month. onPick(key, from, to)
const VehicleQuickRange = ({ active, onPick }) => (
  <div className="flex items-center gap-2">
    {BUTTONS.map(([key, label, color]) => (
      <button key={key} type="button" onClick={() => onPick(key, ...RANGES[key]())}
        className={`px-4 py-2 rounded-lg text-sm font-semibold text-white shadow-md cursor-pointer ${color} ${active === key ? "ring-2 ring-offset-1 ring-slate-400" : ""}`}>
        {label}</button>
    ))}
  </div>
);

export default VehicleQuickRange;