import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FiMail, FiX, FiTrash2, FiPlus, FiLoader } from "react-icons/fi";
import {
  useGetMailRecipientsQuery,
  useAddMailRecipientMutation,
  useUpdateMailRecipientMutation,
} from "../../redux/api/mailManagementApi";

// Recipients of the daily 09:00 "Unloading Pending" mail. Uses the shared
// Mail Management recipients list: adding an address ticks the
// "unloading_pending" task for it (creating the recipient if new); removing
// only unticks the task, so the person keeps any other mails they get.
const TASK = "unloading_pending";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const toBody = (r, tasks) => ({
  name: r.name,
  email: r.email,
  department: r.department,
  designation: r.designation,
  status: r.status,
  tasks,
});

const UnloadingPendingMailDialog = ({ open, onClose }) => {
  const { data: all = [], isLoading, error } = useGetMailRecipientsQuery(
    undefined,
    { skip: !open },
  );
  const [addRecipient, { isLoading: adding }] = useAddMailRecipientMutation();
  const [updateRecipient] = useUpdateMailRecipientMutation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const recipients = useMemo(
    () => all.filter((r) => r.tasks?.includes(TASK)),
    [all],
  );

  if (!open) return null;

  const handleAdd = async () => {
    const em = email.trim();
    if (!EMAIL_RE.test(em)) return toast.error("Enter a valid email address.");
    const existing = all.find(
      (r) => r.email?.toLowerCase() === em.toLowerCase(),
    );
    try {
      if (existing) {
        if (existing.tasks?.includes(TASK))
          return toast.error("Already receiving this mail.");
        await updateRecipient({
          id: existing.id,
          ...toBody(existing, [...(existing.tasks || []), TASK]),
          status: true,
        }).unwrap();
      } else {
        await addRecipient({
          name: name.trim() || em.split("@")[0],
          email: em,
          status: true,
          tasks: [TASK],
        }).unwrap();
      }
      toast.success(`${em} will get the 9:00 AM mail.`);
      setName("");
      setEmail("");
    } catch (e) {
      toast.error(e?.data?.message || "Could not save recipient.");
    }
  };

  const handleRemove = async (r) => {
    try {
      await updateRecipient({
        id: r.id,
        ...toBody(r, r.tasks.filter((t) => t !== TASK)),
      }).unwrap();
      toast.success(`${r.email} removed.`);
    } catch (e) {
      toast.error(e?.data?.message || "Could not remove recipient.");
    }
  };

  const noAccess = error?.status === 403 || error?.status === 401;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <FiMail size={16} className="text-blue-600" /> Mail Recipients
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Daily at 9:00 AM — pending summary + Excel list
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 cursor-pointer"
          >
            <FiX size={18} />
          </button>
        </div>

        {noAccess ? (
          <p className="p-5 text-sm text-red-500">
            You need access to Mail Management › Recipients &amp; Tasks to
            manage these recipients.
          </p>
        ) : (
          <>
            <div className="p-5 border-b border-gray-100 flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="flex-1 min-w-[120px] px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-blue-500"
              />
              <input
                type="email"
                placeholder="email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                className="flex-[2] min-w-[180px] px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-blue-500"
              />
              <button
                onClick={handleAdd}
                disabled={adding}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {adding ? (
                  <FiLoader size={13} className="animate-spin" />
                ) : (
                  <FiPlus size={13} />
                )}
                Add
              </button>
            </div>

            <div className="flex-1 overflow-auto p-2">
              {isLoading ? (
                <p className="p-4 text-sm text-gray-400 flex items-center gap-2">
                  <FiLoader className="animate-spin" /> Loading…
                </p>
              ) : recipients.length === 0 ? (
                <p className="p-4 text-sm text-gray-400">
                  No recipients yet — add an email above.
                </p>
              ) : (
                recipients.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-gray-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-gray-800 truncate">
                        {r.email}
                        {!r.status && (
                          <span className="ml-2 text-[10px] text-amber-600 border border-amber-200 bg-amber-50 rounded px-1">
                            inactive
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-gray-400 truncate">{r.name}</p>
                    </div>
                    <button
                      onClick={() => handleRemove(r)}
                      title="Stop sending this mail"
                      className="text-gray-400 hover:text-red-500 p-1.5 cursor-pointer"
                    >
                      <FiTrash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default UnloadingPendingMailDialog;
