// Settings kept on this phone by the Android app, not in the household's saved data. Shown only inside the app.
import { useState } from 'react';
import { DAYS, DAY_LONG } from '@provisions/shared';
import { useSaveStatus } from '../../components/SaveStatus';
import { Section } from '../../components/Section';
import { fieldCls } from '../../components/ui';
import { bridge, isAndroidApp, parseShoppingReminder, type ShoppingReminder } from '../../lib/androidApp';

export function PhoneAppSection() {
  const native = bridge();
  if (!isAndroidApp() || typeof native?.getShoppingReminder !== 'function') return null;
  return (
    <Section title="Phone app" caption="Set on this phone only.">
      <ShoppingReminderRows />
    </Section>
  );
}

function ShoppingReminderRows() {
  const { track } = useSaveStatus();
  const [reminder, setReminder] = useState<ShoppingReminder>(() => parseShoppingReminder(bridge()?.getShoppingReminder?.()));
  const [notice, setNotice] = useState<string | null>(null);

  // The app keeps the value. A refusal is shown in the save pill, with its retry.
  function save(next: ShoppingReminder) {
    setReminder(next);
    const write = (): Promise<void> =>
      new Promise((resolve, reject) => {
        if (bridge()?.setShoppingReminder?.(JSON.stringify(next))) resolve();
        else reject(new Error("Couldn't save the shopping reminder"));
      });
    track(write(), write).catch(() => {}); // track() shows a failure in the save pill.
  }

  function setEnabled(enabled: boolean) {
    // Reminders need notifications. Ask for them when the reminder is turned on and they are not allowed yet.
    if (enabled && bridge()?.notificationsAllowed?.() === false) {
      bridge()?.requestNotifications?.();
      setNotice('Allow notifications for Provisions to get the reminder.');
    } else {
      setNotice(null);
    }
    save({ ...reminder, enabled });
  }

  return (
    <div className="space-y-4">
      <label className="flex min-h-11 items-center justify-between gap-4">
        <span className="text-base text-paper">Shopping reminder</span>
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-5 shrink-0"
          checked={reminder.enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
      </label>
      <label className="flex items-center justify-between gap-4">
        <span className="text-base text-paper">Reminder day</span>
        <select className={`${fieldCls} w-40`} value={reminder.day} onChange={(e) => save({ ...reminder, day: Number(e.target.value) })}>
          {DAYS.map((d, i) => (
            <option key={d} value={i}>
              {DAY_LONG[d]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-4">
        <span className="text-base text-paper">Reminder time</span>
        <input
          type="time"
          className={`${fieldCls} w-40`}
          value={reminder.time}
          onChange={(e) => {
            if (/^\d{2}:\d{2}$/.test(e.target.value)) save({ ...reminder, time: e.target.value });
          }}
        />
      </label>
      {notice && <p className="text-sm text-muted">{notice}</p>}
    </div>
  );
}
