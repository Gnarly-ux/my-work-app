"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type RepeatType = "none" | "daily" | "weekly" | "weekdays";

type ScheduleItem = {
  id: string;
  groupId: string;
  date: string;
  title: string;
  start: string;
  end: string;
  color: string;
  allDay: boolean;
  repeat: RepeatType;
};

const timeSlots = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
];

const colorOptions = [
  { value: "bg-red-100 border-red-300", dot: "bg-red-400" },
  { value: "bg-blue-100 border-blue-300", dot: "bg-blue-400" },
  { value: "bg-green-100 border-green-300", dot: "bg-green-400" },
  { value: "bg-yellow-100 border-yellow-300", dot: "bg-yellow-400" },
  { value: "bg-purple-100 border-purple-300", dot: "bg-purple-400" },
  { value: "bg-pink-100 border-pink-300", dot: "bg-pink-400" },
  { value: "bg-orange-100 border-orange-300", dot: "bg-orange-400" },
  { value: "bg-indigo-100 border-indigo-300", dot: "bg-indigo-400" },
  { value: "bg-gray-100 border-gray-300", dot: "bg-gray-400" },
];

const repeatOptions: { value: RepeatType; label: string }[] = [
  { value: "none", label: "반복 안 함" },
  { value: "daily", label: "매일" },
  { value: "weekly", label: "매주" },
  { value: "weekdays", label: "평일만" },
];

const STORAGE_KEY = "daily-planner-schedules-v3";

function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatKoreanDate(date: Date) {
  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function formatMonthLabel(date: Date) {
  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
  });
}

function getTopPosition(start: string) {
  const index = timeSlots.indexOf(start);
  return index < 0 ? 0 : index * 64;
}

function getHeight(start: string, end: string) {
  const startIndex = timeSlots.indexOf(start);
  const endIndex = timeSlots.indexOf(end);
  if (startIndex < 0 || endIndex < 0) return 64;
  return Math.max((endIndex - startIndex) * 64, 64);
}

function getCalendarDays(baseDate: Date) {
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const firstWeekday = firstDay.getDay();
  const startDate = new Date(year, month, 1 - firstWeekday);

  const days: Date[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    days.push(d);
  }
  return days;
}

function addDays(baseDate: Date, amount: number) {
  const next = new Date(baseDate);
  next.setDate(next.getDate() + amount);
  return next;
}

function isSameDate(a: Date, b: Date) {
  return formatDateKey(a) === formatDateKey(b);
}

function timeToMinutes(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function minutesToTime(totalMinutes: number) {
  const safe = Math.max(0, Math.min(totalMinutes, 23 * 60 + 59));
  const hour = Math.floor(safe / 60);
  const minute = safe % 60;
  return `${`${hour}`.padStart(2, "0")}:${`${minute}`.padStart(2, "0")}`;
}

function getNowMinutes(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

function normalizeSchedules(items: ScheduleItem[]) {
  return items.map((item) => ({
    ...item,
    groupId: item.groupId || item.id,
    allDay: item.allDay ?? false,
    repeat: item.repeat ?? "none",
  }));
}

function compareSchedules(a: ScheduleItem, b: ScheduleItem) {
  if (a.date === b.date) {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return timeToMinutes(a.start) - timeToMinutes(b.start);
  }
  return a.date.localeCompare(b.date);
}

function getStatus(schedule: ScheduleItem, now: Date) {
  const todayKey = formatDateKey(now);
  if (schedule.date !== todayKey || schedule.allDay) return "normal";

  const nowMinutes = getNowMinutes(now);
  const start = timeToMinutes(schedule.start);
  const end = timeToMinutes(schedule.end);

  if (nowMinutes >= start && nowMinutes < end) return "active";
  if (nowMinutes >= start - 30 && nowMinutes < start) return "upcoming";
  return "normal";
}

function shouldIncludeDate(date: Date, baseStartDate: Date, repeat: RepeatType) {
  if (repeat === "none" || repeat === "daily") return true;
  if (repeat === "weekly") return date.getDay() === baseStartDate.getDay();
  if (repeat === "weekdays") {
    const day = date.getDay();
    return day >= 1 && day <= 5;
  }
  return true;
}

function createDateRange(startDate: string, endDate: string, repeat: RepeatType) {
  const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
  const [endYear, endMonth, endDay] = endDate.split("-").map(Number);

  const start = new Date(startYear, startMonth - 1, startDay);
  const end = new Date(endYear, endMonth - 1, endDay);

  const dates: string[] = [];
  const cursor = new Date(start);

  while (cursor <= end) {
    if (shouldIncludeDate(cursor, start, repeat)) {
      dates.push(formatDateKey(cursor));
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return dates;
}

function makeInitialSchedules() {
  const today = new Date();
  const todayKey = formatDateKey(today);
  const tomorrowKey = formatDateKey(addDays(today, 1));
  const plus2Key = formatDateKey(addDays(today, 2));

  const groupA = crypto.randomUUID();
  const groupB = crypto.randomUUID();
  const groupC = crypto.randomUUID();
  const groupD = crypto.randomUUID();

  return [
    {
      id: crypto.randomUUID(),
      groupId: groupA,
      date: todayKey,
      title: "거래처 메일 답장",
      start: "10:00",
      end: "10:30",
      color: "bg-red-100 border-red-300",
      allDay: false,
      repeat: "none" as RepeatType,
    },
    {
      id: crypto.randomUUID(),
      groupId: groupB,
      date: todayKey,
      title: "리포트 데이터 정리",
      start: "14:00",
      end: "15:00",
      color: "bg-blue-100 border-blue-300",
      allDay: false,
      repeat: "none" as RepeatType,
    },
    {
      id: crypto.randomUUID(),
      groupId: groupC,
      date: tomorrowKey,
      title: "팀 회의",
      start: "11:00",
      end: "12:00",
      color: "bg-purple-100 border-purple-300",
      allDay: false,
      repeat: "none" as RepeatType,
    },
    {
      id: crypto.randomUUID(),
      groupId: groupD,
      date: plus2Key,
      title: "출장",
      start: "00:00",
      end: "23:59",
      color: "bg-gray-100 border-gray-300",
      allDay: true,
      repeat: "none" as RepeatType,
    },
  ] satisfies ScheduleItem[];
}

export default function Home() {
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [calendarMonth, setCalendarMonth] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [isMonthModalOpen, setIsMonthModalOpen] = useState(false);
  const [detailDate, setDetailDate] = useState<Date | null>(null);

  const [isDateEditOpen, setIsDateEditOpen] = useState(false);
  const [inputYear, setInputYear] = useState(String(new Date().getFullYear()));
  const [inputMonth, setInputMonth] = useState(String(new Date().getMonth() + 1));
  const [inputDay, setInputDay] = useState(String(new Date().getDate()));

  const [now, setNow] = useState(new Date());
  const [notifiedIds, setNotifiedIds] = useState<string[]>([]);
  const [popupSchedule, setPopupSchedule] = useState<ScheduleItem | null>(null);

  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [isLoaded, setIsLoaded] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [fontSize, setFontSize] = useState(16);
  const [showSettings, setShowSettings] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [startDateInput, setStartDateInput] = useState(formatDateKey(new Date()));
  const [endDateInput, setEndDateInput] = useState(formatDateKey(new Date()));
  const [startInput, setStartInput] = useState("09:00");
  const [endInput, setEndInput] = useState("10:00");
  const [colorInput, setColorInput] = useState(colorOptions[1].value);
  const [allDayInput, setAllDayInput] = useState(false);
  const [repeatInput, setRepeatInput] = useState<RepeatType>("none");

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingMode, setEditingMode] = useState<"single" | "group">("single");

  const startDateRef = useRef<HTMLInputElement>(null);
  const endDateRef = useRef<HTMLInputElement>(null);
  const startTimeRef = useRef<HTMLInputElement>(null);
  const endTimeRef = useRef<HTMLInputElement>(null);

  const realToday = new Date();
  const todayText = formatKoreanDate(selectedDate);
  const selectedDateKey = formatDateKey(selectedDate);

  useEffect(() => {
  if (!user) return;

  async function fetchSchedules() {
    const { data, error } = await supabase
      .from("schedules")
      .select("*")
      .eq("user_id", user!.id)
      .order("date", { ascending: true });

    if (error) {
      console.error("불러오기 실패:", error);
      return;
    }

    if (data) {
      const mapped = data.map((item) => ({
        id: item.id,
        groupId: item.group_id,
        title: item.title,
        date: item.date,
        start: item.start_time,
        end: item.end_time,
        color: item.color,
        allDay: item.all_day,
        repeat: item.repeat_type,
      }));

      setSchedules(mapped.sort(compareSchedules));
    }
  }

  fetchSchedules();
}, [user]);

  useEffect(() => {
    if (!isLoaded) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(schedules));
  }, [schedules, isLoaded]);

  useEffect(() => {
    const interval = setInterval(() => {
      const current = new Date();
      setNow(current);

      const currentKey = formatDateKey(current);
      const currentMinutes = getNowMinutes(current);

      schedules.forEach((schedule) => {
        if (schedule.date !== currentKey) return;
        if (notifiedIds.includes(schedule.id)) return;

        if (schedule.allDay) {
          if (current.getHours() === 9 && current.getMinutes() < 1) {
              if (notificationsEnabled) {
                  setPopupSchedule(schedule);
              }
            setNotifiedIds((prev) => [...prev, schedule.id]);
          }
          return;
        }

        const start = timeToMinutes(schedule.start);
        if (currentMinutes >= start && currentMinutes < start + 1) {
            if (notificationsEnabled) {
            setPopupSchedule(schedule);
          }
          setNotifiedIds((prev) => [...prev, schedule.id]);
          setSelectedDate(current);
          setCalendarMonth(new Date(current.getFullYear(), current.getMonth(), 1));
        }
      });
    }, 15000);

    return () => clearInterval(interval);
  }, [schedules, notifiedIds]);

  useEffect(() => {
    if (!popupSchedule) return;

    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (!AudioContextClass) return;

      const ctx = new AudioContextClass();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.value = 0.02;

      oscillator.connect(gain);
      gain.connect(ctx.destination);

      oscillator.start();

      setTimeout(() => {
        oscillator.stop();
        ctx.close();
      }, 250);
    } catch {
      // ignore
    }
  }, [popupSchedule]);

useEffect(() => {
  async function loadUser() {
    const { data, error } = await supabase.auth.getUser();

    if (error) {
      console.error("유저 불러오기 실패:", error);
      return;
    }

    if (data.user) {
      setUser({
        id: data.user.id,
        email: data.user.email ?? undefined,
      });
    } else {
      setUser(null);
    }
  }

  loadUser();

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user) {
      setUser({
        id: session.user.id,
        email: session.user.email ?? undefined,
      });
    } else {
      setUser(null);
    }
  });

  return () => {
    subscription.unsubscribe();
  };
}, []);

  const daySchedules = useMemo(() => {
    return schedules
      .filter((item) => item.date === selectedDateKey)
      .sort(compareSchedules);
  }, [schedules, selectedDateKey]);

  const detailSchedules = useMemo(() => {
    if (!detailDate) return [];
    return schedules
      .filter((item) => item.date === formatDateKey(detailDate))
      .sort(compareSchedules);
  }, [schedules, detailDate]);

  const miniCalendarDays = useMemo(() => getCalendarDays(calendarMonth), [calendarMonth]);
  const bigCalendarDays = useMemo(() => getCalendarDays(calendarMonth), [calendarMonth]);

  function countSchedulesByDate(date: Date) {
    const key = formatDateKey(date);
    return schedules.filter((item) => item.date === key).length;
  }

  function changeSelectedDate(nextDate: Date) {
    setSelectedDate(nextDate);
    setCalendarMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
    setInputYear(String(nextDate.getFullYear()));
    setInputMonth(String(nextDate.getMonth() + 1));
    setInputDay(String(nextDate.getDate()));
    setStartDateInput(formatDateKey(nextDate));
    setEndDateInput(formatDateKey(nextDate));
  }

  function openMonthCalendar(date: Date) {
    changeSelectedDate(date);
    setIsMonthModalOpen(true);
  }

  function openDetail(date: Date) {
    changeSelectedDate(date);
    setDetailDate(date);
  }

  function moveDay(amount: number) {
    const next = addDays(selectedDate, amount);
    changeSelectedDate(next);
  }

  function goToToday() {
    const today = new Date();
    changeSelectedDate(today);
    setIsDateEditOpen(false);
  }

  function submitManualDate() {
    const year = Number(inputYear);
    const month = Number(inputMonth);
    const day = Number(inputDay);

    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      year < 1900 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      alert("올바른 년, 월, 일을 입력해 주세요.");
      return;
    }

    const next = new Date(year, month - 1, day);

    if (
      next.getFullYear() !== year ||
      next.getMonth() !== month - 1 ||
      next.getDate() !== day
    ) {
      alert("존재하지 않는 날짜예요.");
      return;
    }

    changeSelectedDate(next);
    setIsDateEditOpen(false);
  }

  function getCardClass(schedule: ScheduleItem) {
    if (schedule.allDay) {
      return `${schedule.color} ring-1 ring-neutral-300`;
    }

    const status = getStatus(schedule, now);

    if (status === "active") {
      return `${schedule.color} ring-2 ring-black shadow-lg scale-[1.01]`;
    }

    if (status === "upcoming") {
      return `${schedule.color} ring-2 ring-amber-400 shadow-md`;
    }

    return schedule.color;
  }

  function resetForm() {
    setTitleInput("");
    setStartDateInput(selectedDateKey);
    setEndDateInput(selectedDateKey);
    setStartInput("09:00");
    setEndInput("10:00");
    setColorInput(colorOptions[1].value);
    setAllDayInput(false);
    setRepeatInput("none");
    setEditingGroupId(null);
    setEditingMode("single");
  }

 async function addSchedule() {
  const trimmedTitle = titleInput.trim();

  if (!trimmedTitle) {
    alert("일정 제목을 입력해 주세요.");
    return;
  }

  if (!startDateInput || !endDateInput) {
    alert("시작일과 종료일을 입력해 주세요.");
    return;
  }

  if (endDateInput < startDateInput) {
    alert("종료일은 시작일보다 빠를 수 없어요.");
    return;
  }

  if (!allDayInput && timeToMinutes(endInput) <= timeToMinutes(startInput)) {
    alert("종료 시간은 시작 시간보다 뒤여야 해요.");
    return;
  }

  const dates = createDateRange(startDateInput, endDateInput, repeatInput);

  if (dates.length === 0) {
    alert("선택한 조건으로 생성되는 날짜가 없어요.");
    return;
  }

  const groupId = crypto.randomUUID();

  const rows = dates.map((date) => ({
    group_id: groupId,
    user_id: user!.id,
    title: trimmedTitle,
    date,
    start_time: allDayInput ? "00:00" : startInput,
    end_time: allDayInput ? "23:59" : endInput,
    color: colorInput,
    all_day: allDayInput,
    repeat_type: repeatInput,
  }));

  console.log("DB에 저장할 rows:", rows);

  const { data, error } = await supabase
    .from("schedules")
    .insert(rows)
    .select();

  console.log("insert 결과 data:", data);
  console.log("insert 결과 error:", error);

  if (error) {
    alert(`일정 저장 실패: ${error.message}`);
    return;
  }

  if (!data || data.length === 0) {
    alert("DB 응답이 비어 있어요. 콘솔을 확인해 주세요.");
    return;
  }

  const mapped = data.map((item) => ({
    id: item.id,
    groupId: item.group_id,
    title: item.title,
    date: item.date,
    start: item.start_time,
    end: item.end_time,
    color: item.color,
    allDay: item.all_day,
    repeat: item.repeat_type,
  }));

  setSchedules((prev) => [...prev, ...mapped].sort(compareSchedules));
  alert("일정이 DB에 저장됐어요.");
  resetForm();
}

  function startEditSchedule(schedule: ScheduleItem) {
    const sameGroup = schedules
      .filter((item) => item.groupId === schedule.groupId)
      .sort(compareSchedules);

    setTitleInput(schedule.title);
    setColorInput(schedule.color);
    setAllDayInput(schedule.allDay);
    setRepeatInput(schedule.repeat);
    setStartInput(schedule.allDay ? "09:00" : schedule.start);
    setEndInput(schedule.allDay ? "10:00" : schedule.end);
    setStartDateInput(sameGroup[0]?.date ?? schedule.date);
    setEndDateInput(sameGroup[sameGroup.length - 1]?.date ?? schedule.date);
    setEditingGroupId(schedule.groupId);
    setEditingMode(sameGroup.length > 1 ? "group" : "single");

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

async function saveEditedSchedule() {
  if (!editingGroupId) return;

  const trimmedTitle = titleInput.trim();

  if (!trimmedTitle) {
    alert("일정 제목을 입력해 주세요.");
    return;
  }

  if (!startDateInput || !endDateInput) {
    alert("시작일과 종료일을 입력해 주세요.");
    return;
  }

  if (endDateInput < startDateInput) {
    alert("종료일은 시작일보다 빠를 수 없어요.");
    return;
  }

  if (!allDayInput && timeToMinutes(endInput) <= timeToMinutes(startInput)) {
    alert("종료 시간은 시작 시간보다 뒤여야 해요.");
    return;
  }

  if (editingMode === "single") {
    const target = schedules.find((item) => item.groupId === editingGroupId);
    if (!target) {
      alert("수정할 일정을 찾지 못했어요.");
      return;
    }

    const { data, error } = await supabase
      .from("schedules")
      .update({
        title: trimmedTitle,
        date: startDateInput,
        start_time: allDayInput ? "00:00" : startInput,
        end_time: allDayInput ? "23:59" : endInput,
        color: colorInput,
        all_day: allDayInput,
        repeat_type: "none",
      })
      .eq("id", target.id)
      .eq("user_id", user!.id)
      .select();

    if (error) {
      alert(`수정 실패: ${error.message}`);
      return;
    }

    if (!data || data.length === 0) {
      alert("수정 결과가 비어 있어요.");
      return;
    }

    const updated = data[0];

    setSchedules((prev) =>
      prev
        .map((item) =>
          item.id === target.id
            ? {
                id: updated.id,
                groupId: updated.group_id,
                title: updated.title,
                date: updated.date,
                start: updated.start_time,
                end: updated.end_time,
                color: updated.color,
                allDay: updated.all_day,
                repeat: updated.repeat_type,
              }
            : item
        )
        .sort(compareSchedules)
    );
  } else {
    const newDates = createDateRange(startDateInput, endDateInput, repeatInput);

    if (newDates.length === 0) {
      alert("선택한 조건으로 생성되는 날짜가 없어요.");
      return;
    }

    const { error: deleteError } = await supabase
      .from("schedules")
      .delete()
      .eq("group_id", editingGroupId)
      .eq("user_id", user!.id);

    if (deleteError) {
      alert(`기존 일정 삭제 실패: ${deleteError.message}`);
      return;
    }

    const rows = newDates.map((date) => ({
      group_id: editingGroupId,
      user_id: user!.id,
      title: trimmedTitle,
      date,
      start_time: allDayInput ? "00:00" : startInput,
      end_time: allDayInput ? "23:59" : endInput,
      color: colorInput,
      all_day: allDayInput,
      repeat_type: repeatInput,
    }));

    const { data, error: insertError } = await supabase
      .from("schedules")
      .insert(rows)
      .select();

    if (insertError) {
      alert(`전체 수정 실패: ${insertError.message}`);
      return;
    }

    if (!data) {
      alert("전체 수정 결과가 비어 있어요.");
      return;
    }

    const mapped = data.map((item) => ({
      id: item.id,
      groupId: item.group_id,
      title: item.title,
      date: item.date,
      start: item.start_time,
      end: item.end_time,
      color: item.color,
      allDay: item.all_day,
      repeat: item.repeat_type,
    }));

    setSchedules((prev) =>
      [...prev.filter((item) => item.groupId !== editingGroupId), ...mapped].sort(compareSchedules)
    );
  }

  alert("수정이 저장됐어요.");
  resetForm();
}

async function deleteSchedule(id: string) {
  const ok = window.confirm("이 일정 하나만 삭제할까요?");
  if (!ok) return;

  const { error } = await supabase
    .from("schedules")
    .delete()
    .eq("id", id)
    .eq("user_id", user!.id);

  if (error) {
    alert(`삭제 실패: ${error.message}`);
    return;
  }

  setSchedules((prev) => prev.filter((item) => item.id !== id));
  setNotifiedIds((prev) => prev.filter((savedId) => savedId !== id));

  if (popupSchedule?.id === id) {
    setPopupSchedule(null);
  }
}

async function deleteScheduleGroup(groupId: string) {
  const ok = window.confirm("이 기간/반복 일정 전체를 삭제할까요?");
  if (!ok) return;

  const idsToDelete = schedules
    .filter((item) => item.groupId === groupId)
    .map((item) => item.id);

  const { error } = await supabase
    .from("schedules")
    .delete()
    .eq("group_id", groupId);

  if (error) {
    alert(`전체 삭제 실패: ${error.message}`);
    return;
  }

  setSchedules((prev) => prev.filter((item) => item.groupId !== groupId));
  setNotifiedIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));

  if (popupSchedule && idsToDelete.includes(popupSchedule.id)) {
    setPopupSchedule(null);
  }

  if (editingGroupId === groupId) {
    resetForm();
  }
}

  function getGroupSize(groupId: string) {
    return schedules.filter((item) => item.groupId === groupId).length;
  }

  function openTimePicker(ref: React.RefObject<HTMLInputElement | null>) {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const pickerEl = el as HTMLInputElement & { showPicker?: () => void };
    pickerEl.showPicker?.();
  }

  function openDatePicker(ref: React.RefObject<HTMLInputElement | null>) {
  const el = ref.current;
  if (!el) return;
  el.focus();
  const pickerEl = el as HTMLInputElement & { showPicker?: () => void };
  pickerEl.showPicker?.();
  }

async function handleLogin() {
  if (!emailInput || !passwordInput) {
    alert("이메일과 비밀번호를 입력해 주세요.");
    return;
  }

  setAuthLoading(true);

  const { error } = await supabase.auth.signInWithPassword({
    email: emailInput,
    password: passwordInput,
  });

  setAuthLoading(false);

  if (error) {
    alert(`로그인에 실패했습니다. 이메일과 비밀번호를 확인해주세요.: ${error.message}`);
    return;
  }

  alert("로그인 성공!");
}

async function handleSignup() {
  if (!emailInput || !passwordInput) {
    alert("이메일과 비밀번호를 입력해 주세요.");
    return;
  }

  setAuthLoading(true);

  const { error } = await supabase.auth.signUp({
    email: emailInput,
    password: passwordInput,
  });

  setAuthLoading(false);

  if (error) {
    alert(`회원가입 실패: ${error.message}`);
    return;
  }

  alert("가입이 완료되었습니다. 서비스 이용을 위해 로그인하시기 바랍니다.");
}

async function handleLogout() {
  const { error } = await supabase.auth.signOut();

  if (error) {
    alert(`로그아웃 실패: ${error.message}`);
    return;
  }

  alert("로그아웃 성공!");
}

if (!user) {
  return (
    <main
  className="min-h-screen bg-neutral-100 px-4 py-6 sm:px-6 text-neutral-900"
  style={{ fontSize: `${fontSize}px` }}
>
      <div className="mx-auto flex min-h-[80vh] max-w-md items-center">
        <div className="w-full rounded-3xl bg-white p-6 shadow-sm">
          <p className="text-sm font-medium text-neutral-500">AUTH</p>
          <h1 className="mt-1 text-3xl font-bold">
            {authMode === "login" ? "로그인" : "회원가입"}
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            로그인이 필요합니다.
          </p>

          <div className="mt-6 space-y-4">
            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-500">
                이메일
              </label>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-500">
                비밀번호
              </label>
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
                placeholder="비밀번호"
              />
            </div>
          </div>

          <div className="mt-6 flex gap-2">
            {authMode === "login" ? (
              <button
                className="rounded-2xl bg-black px-5 py-3 text-white hover:bg-neutral-800"
                onClick={handleLogin}
                disabled={authLoading}
              >
                {authLoading ? "로그인 중..." : "로그인"}
              </button>
            ) : (
              <button
                className="rounded-2xl bg-black px-5 py-3 text-white hover:bg-neutral-800"
                onClick={handleSignup}
                disabled={authLoading}
              >
                {authLoading ? "가입 중..." : "회원가입"}
              </button>
            )}

            <button
              className="rounded-2xl bg-neutral-100 px-5 py-3 hover:bg-neutral-200"
              onClick={() =>
                setAuthMode((prev) => (prev === "login" ? "signup" : "login"))
              }
            >
              {authMode === "login" ? "회원가입으로" : "로그인으로"}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

  return (
    <main
  className="min-h-screen bg-neutral-100 px-4 py-6 sm:px-6 text-neutral-900"
  style={{ fontSize: `${fontSize}px` }}
>
      <div className="mx-auto max-w-7xl">
        {showSettings && (
          <div className="mb-4 rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">설정</h2>

            <div className="mt-4 flex items-center justify-between rounded-2xl bg-neutral-100 p-3">
  <div>
    <p className="font-medium">일정 알림</p>
    <p className="text-sm text-neutral-500">
      일정 시간 팝업 표시
    </p>
  </div>

  <button
    onClick={() => setNotificationsEnabled((prev) => !prev)}
    className={`rounded-full px-4 py-2 text-sm font-medium ${
      notificationsEnabled
        ? "bg-black text-white"
        : "bg-neutral-300 text-neutral-700"
    }`}
  >
    {notificationsEnabled ? "ON" : "OFF"}
  </button>
</div>

            <div className="flex items-center gap-2">
              <span className="text-sm">글자 크기</span>

              <button
                onClick={() => setFontSize((prev) => Math.max(12, prev - 2))}
                className="rounded-full bg-neutral-200 px-3 py-1 text-sm hover:bg-neutral-300"
              >
                A-
              </button>

              <button
                onClick={() => setFontSize((prev) => Math.min(24, prev + 2))}
                className="rounded-full bg-neutral-200 px-3 py-1 text-sm hover:bg-neutral-300"
              >
                A+
              </button>
            </div>
          </div>
        )}
        <div className="mb-6 rounded-3xl bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-sm font-medium text-neutral-500">DAILY PLANNER</p>
              <div className="mt-1 flex items-center gap-3">
                <h1 className="text-3xl font-bold">오늘 일정</h1>
                <button
                  className="rounded-full bg-black px-3 py-1 text-sm text-white hover:bg-neutral-800"
                  onClick={goToToday}
                >
                  오늘로 이동
                </button>

                 <button
                  className="rounded-full bg-neutral-200 px-3 py-1 text-sm hover:bg-neutral-300"
                  onClick={handleLogout}
                >
                  로그아웃
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings((prev) => !prev)}
                  className="rounded-full bg-neutral-200 px-3 py-2 hover:bg-neutral-300"
                >
                  ⚙
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                className="rounded-2xl bg-neutral-100 px-4 py-3 text-lg hover:bg-neutral-200"
                onClick={() => moveDay(-1)}
              >
                ←
              </button>

              <button
                className="rounded-2xl border border-neutral-200 bg-white px-5 py-3 text-sm font-medium shadow-sm hover:bg-neutral-50"
                onClick={() => setIsDateEditOpen(true)}
              >
                {todayText}
              </button>

              <button
                className="rounded-2xl bg-neutral-100 px-4 py-3 text-lg hover:bg-neutral-200"
                onClick={() => moveDay(1)}
              >
                →
              </button>
            </div>
          </div>
        </div>

        <div className="mb-6 rounded-3xl bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-bold">{editingGroupId ? "일정 수정" : "일정 추가"}</h2>
            <span className="text-sm text-neutral-500">
              {editingGroupId ? "수정 모드" : "새 일정 저장됨"}
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <div className="xl:col-span-2">
              <label className="mb-2 block text-xs font-medium text-neutral-500">일정 제목</label>
              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="예: 거래처 회신 보내기"
                className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
              />
            </div>

            <button
              type="button"
              className="flex w-full flex-col items-start rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-left outline-none"
              onClick={() => openDatePicker(startDateRef)}
            >
              <label className="mb-2 block text-xs font-medium text-neutral-500">시작일</label>
              <input
                ref={startDateRef}
                type="date"
                value={startDateInput}
                onChange={(e) => {
                  const value = e.target.value;
                  setStartDateInput(value);
                  setEndDateInput((prev) => (!prev || prev < value ? value : prev));
                }}
                className="w-full bg-transparent outline-none"
              />
            </button>

            <button
              type="button"
              className="flex w-full flex-col items-start rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-left outline-none"
              onClick={() => openDatePicker(endDateRef)}
            >
              <label className="mb-2 block text-xs font-medium text-neutral-500">종료일</label>
              <input
                ref={endDateRef}
                type="date"
                value={endDateInput}
                onChange={(e) => setEndDateInput(e.target.value)}
                className="w-full bg-transparent outline-none"
              />
            </button>

            <button
              type="button"
              className={`flex w-full flex-col items-start rounded-2xl border px-4 py-3 text-left outline-none ${
                allDayInput ? "border-neutral-200 bg-neutral-100 opacity-60" : "border-neutral-300 bg-white"
              }`}
              onClick={() => !allDayInput && openTimePicker(startTimeRef)}
            >
              <label className="mb-2 block text-xs font-medium text-neutral-500">시작 시간</label>
              <input
                ref={startTimeRef}
                type="time"
                value={startInput}
                onChange={(e) => {
                  const value = e.target.value;
                  setStartInput(value);
                  setEndInput(minutesToTime(timeToMinutes(value) + 60));
                }}
                disabled={allDayInput}
                className="w-full bg-transparent outline-none"
              />
            </button>

            <button
              type="button"
              className={`flex w-full flex-col items-start rounded-2xl border px-4 py-3 text-left outline-none ${
                allDayInput ? "border-neutral-200 bg-neutral-100 opacity-60" : "border-neutral-300 bg-white"
              }`}
              onClick={() => !allDayInput && openTimePicker(endTimeRef)}
            >
              <label className="mb-2 block text-xs font-medium text-neutral-500">종료 시간</label>
              <input
                ref={endTimeRef}
                type="time"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                disabled={allDayInput}
                className="w-full bg-transparent outline-none"
              />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 rounded-2xl bg-neutral-100 px-4 py-3 text-sm">
              <input
                type="checkbox"
                checked={allDayInput}
                onChange={(e) => setAllDayInput(e.target.checked)}
              />
              종일 일정
            </label>

            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-500">반복</label>
              <select
                value={repeatInput}
                onChange={(e) => setRepeatInput(e.target.value as RepeatType)}
                className="rounded-2xl border border-neutral-300 bg-white px-4 py-3 outline-none focus:border-black"
              >
                {repeatOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-500">색상</label>
              <div className="flex flex-wrap gap-2">
                {colorOptions.map((color) => {
                  const isSelected = colorInput === color.value;

                  return (
                    <button
                      key={color.value}
                      type="button"
                      className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                        isSelected
                          ? "scale-110 border-black shadow-md"
                          : "border-neutral-300 hover:scale-105 hover:border-neutral-400"
                      }`}
                      onClick={() => setColorInput(color.value)}
                      aria-label="색상 선택"
                    >
                      <span className={`h-5 w-5 rounded-full ${color.dot}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {!editingGroupId ? (
              <button
                className="rounded-2xl bg-black px-5 py-3 text-white hover:bg-neutral-800"
                onClick={addSchedule}
              >
                일정 추가
              </button>
            ) : (
              <>
                <button
                  className="rounded-2xl bg-black px-5 py-3 text-white hover:bg-neutral-800"
                  onClick={saveEditedSchedule}
                >
                  수정 저장
                </button>

                <button
                  className="rounded-2xl bg-neutral-100 px-5 py-3 hover:bg-neutral-200"
                  onClick={resetForm}
                >
                  취소
                </button>

                <div className="flex items-center gap-2 rounded-2xl bg-neutral-100 px-3 py-2 text-sm">
                  <button
                    className={`rounded-xl px-3 py-1 ${
                      editingMode === "single" ? "bg-black text-white" : "bg-white"
                    }`}
                    onClick={() => setEditingMode("single")}
                  >
                    하루만
                  </button>
                  <button
                    className={`rounded-xl px-3 py-1 ${
                      editingMode === "group" ? "bg-black text-white" : "bg-white"
                    }`}
                    onClick={() => setEditingMode("group")}
                  >
                    전체
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[280px_320px_1fr]">
          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">미니 캘린더</h2>
              <button
                className="rounded-xl bg-neutral-100 px-3 py-2 text-xs font-medium hover:bg-neutral-200"
                onClick={() => setIsMonthModalOpen(true)}
              >
                크게 보기
              </button>
            </div>

            <div className="mb-3 flex items-center justify-between">
              <button
                className="rounded-xl bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                  )
                }
              >
                ←
              </button>
              <button
                className="text-sm font-semibold"
                onClick={() => setIsMonthModalOpen(true)}
              >
                {formatMonthLabel(calendarMonth)}
              </button>
              <button
                className="rounded-xl bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                  )
                }
              >
                →
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-neutral-500">
              {["일", "월", "화", "수", "목", "금", "토"].map((day, index) => (
                <div
                  key={day}
                  className={`py-2 ${
                    index === 0 ? "text-red-500" : index === 6 ? "text-blue-500" : ""
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {miniCalendarDays.map((day) => {
                const isCurrentMonth = day.getMonth() === calendarMonth.getMonth();
                const isSelected = isSameDate(day, selectedDate);
                const isToday = isSameDate(day, realToday);
                const scheduleCount = countSchedulesByDate(day);
                const weekday = day.getDay();

                return (
                  <button
                    key={formatDateKey(day)}
                    className={`relative aspect-square rounded-md border p-1 text-sm transition ${
                      isSelected
                        ? "border-black bg-black text-white"
                        : isToday
                          ? "border-black bg-neutral-50"
                          : "border-neutral-300 bg-white hover:bg-neutral-50"
                    } ${!isCurrentMonth ? "opacity-35" : ""}`}
                    onClick={() => openMonthCalendar(day)}
                  >
                    <div
                      className={`mt-1 text-center font-medium ${
                        !isSelected
                          ? weekday === 0
                            ? "text-red-500"
                            : weekday === 6
                              ? "text-blue-500"
                              : "text-neutral-800"
                          : ""
                      }`}
                    >
                      {day.getDate()}
                    </div>

                    {scheduleCount > 0 && (
                      <div
                        className={`absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${
                          isSelected ? "bg-white" : "bg-neutral-900"
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-xl font-bold">선택한 날짜 일정</h2>

            <div className="mb-4 rounded-2xl bg-neutral-100 px-4 py-3 text-sm font-medium">
              {todayText}
            </div>

            <div className="space-y-3">
              {daySchedules.length > 0 ? (
                daySchedules.map((item) => {
                  const status = getStatus(item, now);
                  const groupSize = getGroupSize(item.groupId);

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 transition ${getCardClass(item)}`}
                      onClick={() => startEditSchedule(item)}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{item.title}</p>
                          <p className="mt-1 text-sm text-neutral-600">
                            {item.allDay ? "종일 일정" : `${item.start} - ${item.end}`}
                          </p>
                          {groupSize > 1 && (
                            <p className="mt-1 text-xs text-neutral-500">
                              기간/반복 일정 ({groupSize}개)
                            </p>
                          )}
                          {item.repeat !== "none" && (
                            <p className="mt-1 text-xs text-neutral-500">
                              반복: {repeatOptions.find((r) => r.value === item.repeat)?.label}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-2">
                          {status === "active" && (
                            <span className="rounded-full bg-black px-2 py-1 text-xs text-white">
                              진행 중
                            </span>
                          )}

                          {status === "upcoming" && (
                            <span className="rounded-full bg-amber-400 px-2 py-1 text-xs text-black">
                              곧 시작
                            </span>
                          )}

                          <button
                            className="rounded-xl bg-white/80 px-3 py-1 text-xs text-neutral-700 hover:bg-white"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteSchedule(item.id);
                            }}
                          >
                            하루 삭제
                          </button>

                          {groupSize > 1 && (
                            <button
                              className="rounded-xl bg-white/80 px-3 py-1 text-xs text-neutral-700 hover:bg-white"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteScheduleGroup(item.groupId);
                              }}
                            >
                              전체 삭제
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="rounded-2xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500">
                  이 날짜에는 등록된 일정이 없어요.
                </div>
              )}
            </div>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">시간표</h2>
              <span className="text-sm text-neutral-500">30분 단위</span>
            </div>

            <div className="mb-3 space-y-2">
              {daySchedules
                .filter((item) => item.allDay)
                .map((item) => (
                  <button
                    key={`${item.id}-allday`}
                    className={`w-full rounded-2xl border p-3 text-left shadow-sm ${getCardClass(item)}`}
                    onClick={() => startEditSchedule(item)}
                  >
                    <p className="font-semibold">{item.title}</p>
                    <p className="mt-1 text-sm text-neutral-600">종일 일정</p>
                  </button>
                ))}
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-neutral-200">
              <div className="grid grid-cols-[88px_1fr] bg-neutral-50 text-sm font-semibold">
                <div className="border-b border-r border-neutral-200 px-4 py-3">시간</div>
                <div className="border-b border-neutral-200 px-4 py-3">일정</div>
              </div>

              <div className="relative">
                {timeSlots.map((time) => (
                  <div key={time} className="grid h-16 grid-cols-[88px_1fr]">
                    <div className="border-r border-b border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
                      {time}
                    </div>
                    <div className="border-b border-neutral-200 bg-white" />
                  </div>
                ))}

                <div className="absolute inset-0 left-[88px]">
                  {daySchedules
                    .filter((item) => !item.allDay)
                    .map((item) => {
                      const status = getStatus(item, now);

                      return (
                        <button
                          key={`${item.id}-block`}
                          className={`absolute left-3 right-3 rounded-2xl border p-3 text-left shadow-sm transition ${
                            status === "active"
                              ? `${item.color} ring-2 ring-black shadow-xl`
                              : status === "upcoming"
                                ? `${item.color} ring-2 ring-amber-400`
                                : item.color
                          }`}
                          style={{
                            top: `${getTopPosition(item.start)}px`,
                            height: `${getHeight(item.start, item.end)}px`,
                          }}
                          onClick={() => startEditSchedule(item)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-bold">{item.title}</p>
                              <p className="mt-1 text-xs text-neutral-600">
                                {item.start} - {item.end}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-2">
                              {status === "active" && (
                                <span className="rounded-full bg-black px-2 py-1 text-[10px] text-white">
                                  진행 중
                                </span>
                              )}

                              {status === "upcoming" && (
                                <span className="rounded-full bg-amber-400 px-2 py-1 text-[10px] text-black">
                                  곧 시작
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {isDateEditOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
            <div className="mb-5">
              <p className="text-sm font-medium text-neutral-500">DATE PICKER</p>
              <h3 className="mt-1 text-2xl font-bold">날짜 직접 입력</h3>
              <p className="mt-2 text-sm text-neutral-500">
                년 / 월 / 일을 입력해서 원하는 날짜로 이동해요.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-2 block text-xs font-medium text-neutral-500">년</label>
                <input
                  value={inputYear}
                  onChange={(e) => setInputYear(e.target.value)}
                  className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
                  inputMode="numeric"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-neutral-500">월</label>
                <input
                  value={inputMonth}
                  onChange={(e) => setInputMonth(e.target.value)}
                  className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
                  inputMode="numeric"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-neutral-500">일</label>
                <input
                  value={inputDay}
                  onChange={(e) => setInputDay(e.target.value)}
                  className="w-full rounded-2xl border border-neutral-300 px-4 py-3 outline-none focus:border-black"
                  inputMode="numeric"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                className="rounded-2xl bg-black px-4 py-3 text-white"
                onClick={submitManualDate}
              >
                이동
              </button>

              <button
                className="rounded-2xl bg-neutral-100 px-4 py-3 hover:bg-neutral-200"
                onClick={goToToday}
              >
                오늘로
              </button>

              <button
                className="rounded-2xl bg-neutral-100 px-4 py-3 hover:bg-neutral-200"
                onClick={() => setIsDateEditOpen(false)}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {isMonthModalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-3xl bg-white p-6 shadow-xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-neutral-500">MONTH VIEW</p>
                <h2 className="text-2xl font-bold">{formatMonthLabel(calendarMonth)}</h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  className="rounded-2xl bg-neutral-100 px-4 py-2 hover:bg-neutral-200"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                    )
                  }
                >
                  이전달
                </button>
                <button
                  className="rounded-2xl bg-neutral-100 px-4 py-2 hover:bg-neutral-200"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                    )
                  }
                >
                  다음달
                </button>
                <button
                  className="rounded-2xl bg-black px-4 py-2 text-white"
                  onClick={() => setIsMonthModalOpen(false)}
                >
                  닫기
                </button>
              </div>
            </div>

            <div className="mb-2 grid grid-cols-7 gap-3 text-center text-sm font-semibold text-neutral-500">
              {["일", "월", "화", "수", "목", "금", "토"].map((day, index) => (
                <div
                  key={day}
                  className={`py-2 ${
                    index === 0 ? "text-red-500" : index === 6 ? "text-blue-500" : ""
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-3">
              {bigCalendarDays.map((day) => {
                const isCurrentMonth = day.getMonth() === calendarMonth.getMonth();
                const isSelected = isSameDate(day, selectedDate);
                const isToday = isSameDate(day, realToday);
                const dayItems = schedules
                  .filter((item) => item.date === formatDateKey(day))
                  .sort(compareSchedules);
                const weekday = day.getDay();

                return (
                  <button
                    key={`big-${formatDateKey(day)}`}
                    className={`h-[140px] rounded-3xl border p-3 text-left transition ${
                      isSelected
                        ? "border-black bg-neutral-900 text-white"
                        : isToday
                          ? "border-black bg-neutral-50"
                          : "border-neutral-200 bg-white hover:bg-neutral-50"
                    } ${!isCurrentMonth ? "opacity-40" : ""}`}
                    onClick={() => openDetail(day)}
                  >
                    <div className="flex h-full flex-col">
                      <div className="mb-2 flex items-start justify-between">
                        <span
                          className={`text-sm font-bold ${
                            !isSelected
                              ? weekday === 0
                                ? "text-red-500"
                                : weekday === 6
                                  ? "text-blue-500"
                                  : "text-neutral-900"
                              : ""
                          }`}
                        >
                          {day.getDate()}
                        </span>

                        {dayItems.length > 0 && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] ${
                              isSelected ? "bg-white text-black" : "bg-neutral-900 text-white"
                            }`}
                          >
                            {dayItems.length}
                          </span>
                        )}
                      </div>

                      <div className="min-h-0 flex-1 overflow-hidden">
                        <div className="space-y-1">
                          {dayItems.slice(0, 3).map((item) => (
                            <p key={item.id} className="truncate text-xs leading-5">
                              - {item.title}
                              {item.allDay ? " (종일)" : ""}
                            </p>
                          ))}

                          {dayItems.length > 3 && (
                            <p className="text-xs font-medium">+ {dayItems.length - 3}개 더</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {detailDate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-neutral-500">DAY DETAIL</p>
                <h3 className="mt-1 text-2xl font-bold">{formatKoreanDate(detailDate)}</h3>
              </div>

              <button
                className="rounded-2xl bg-black px-4 py-2 text-white"
                onClick={() => setDetailDate(null)}
              >
                닫기
              </button>
            </div>

            <div className="space-y-3">
              {detailSchedules.length > 0 ? (
                detailSchedules.map((item) => {
                  const groupSize = getGroupSize(item.groupId);

                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-neutral-200 p-4"
                      onClick={() => startEditSchedule(item)}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-lg font-bold">{item.title}</p>
                          <p className="mt-2 text-sm text-neutral-700">
                            시간: {item.allDay ? "종일 일정" : `${item.start} - ${item.end}`}
                          </p>
                          <p className="mt-1 text-sm text-neutral-700">날짜: {item.date}</p>
                          {groupSize > 1 && (
                            <p className="mt-1 text-xs text-neutral-500">
                              기간/반복 일정 ({groupSize}개)
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col gap-2">
                          <button
                            className="rounded-xl bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditSchedule(item);
                            }}
                          >
                            수정
                          </button>

                          <button
                            className="rounded-xl bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteSchedule(item.id);
                            }}
                          >
                            하루 삭제
                          </button>

                          {groupSize > 1 && (
                            <button
                              className="rounded-xl bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteScheduleGroup(item.groupId);
                              }}
                            >
                              전체 삭제
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-neutral-500">
                  이 날짜에는 일정이 없어요.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {popupSchedule && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <p className="text-sm font-medium text-neutral-500">SCHEDULE ALERT</p>
            <h3 className="mt-1 text-2xl font-bold">일정 시작 시간이에요</h3>

            <div className="mt-5 rounded-2xl border border-black bg-neutral-50 p-4">
              <p className="text-lg font-bold">{popupSchedule.title}</p>
              <p className="mt-2 text-sm text-neutral-700">
                시간: {popupSchedule.allDay ? "종일 일정" : `${popupSchedule.start} - ${popupSchedule.end}`}
              </p>
              <p className="mt-1 text-sm text-neutral-700">날짜: {popupSchedule.date}</p>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                className="rounded-2xl bg-black px-4 py-3 text-white"
                onClick={() => setPopupSchedule(null)}
              >
                확인
              </button>

              <button
                className="rounded-2xl bg-neutral-100 px-4 py-3 hover:bg-neutral-200"
                onClick={() => {
                  const [year, month, day] = popupSchedule.date.split("-").map(Number);
                  changeSelectedDate(new Date(year, month - 1, day));
                  setPopupSchedule(null);
                }}
              >
                일정 보기
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}