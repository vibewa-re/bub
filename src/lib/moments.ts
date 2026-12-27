import { CalendarDate, type DateValue } from '@internationalized/date';

/** A moment as it is typed: a day and a time on the clock, in the time zone of the browser. */
export type Typed = { day: DateValue | undefined; time: string };

/** Takes a moment apart. Without one, only the time is filled in. */
export function typedFrom(moment: Date | null, time: string): Typed {
	if (!moment) return { day: undefined, time };
	const pad = (value: number) => String(value).padStart(2, '0');
	return {
		day: new CalendarDate(moment.getFullYear(), moment.getMonth() + 1, moment.getDate()),
		time: `${pad(moment.getHours())}:${pad(moment.getMinutes())}`
	};
}

export function momentFrom({ day, time }: Typed): Date | null {
	if (!day || !time) return null;
	const [hours, minutes] = time.split(':').map(Number);
	return new Date(day.year, day.month - 1, day.day, hours, minutes);
}
