"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, User } from "firebase/auth";
import { getFirestore, doc, setDoc, onSnapshot } from "firebase/firestore";


// -------------------------------------------------------------
// 🔑 FIREBASE CONFIG
// -------------------------------------------------------------
const firebaseConfig = {
  apiKey: "AIzaSyAWaNwGLsyFBLbVjRFmQTA1JtvnfDxONH0",
  authDomain: "ebinghausser.firebaseapp.com",
  projectId: "ebinghausser",
  storageBucket: "ebinghausser.firebasestorage.app",
  messagingSenderId: "126433227649",
  appId: "1:126433227649:web:410251ad7cbcc5000d2e80",
  measurementId: "G-4ZB7RQZ1ES"
};

let app: any;
let auth: any = null;
let db: any = null;
let firebaseActive = false;

try {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  auth = getAuth(app);
  db = getFirestore(app);
  firebaseActive = true;
} catch (e) {
  console.warn("Firebase is running in local fallback mode.", e);
}

// -------------------------------------------------------------
// TYPES & CONSTANTS
// -------------------------------------------------------------
type TabType = "home" | "plans" | "assignments" | "timetable" | "calendar" | "focus" | "social" | "settings"| "profile";
type Weekday = "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";

interface LearningPlan { id: string; name: string; imageBase64?: string; totalVolume: number; unit: string; startDate: string; endDate: string; dailyQuota: number; progress: number; }
interface Task { id: string; subject: string; title: string; volume: number; unit: string; duration: number; isReview: boolean; reviewStage?: string; completed: boolean; targetDate: string; planId?: string; isPlanQuota?: boolean; }
interface Assignment { id: string; title: string; subject: string; dueDate: string; completed: boolean; isShared?: boolean; roomName?: string; }
interface TimetableItem { period: number; time: string; subject: string; taskTypes: string[]; }
interface CalendarEvent { id: string; date: string; title: string; type: "event" | "goal" | "assignment"; }

// --- ソーシャル機能（チャット・部屋）用 ---
interface ChatMessage { id: string; senderId: string; senderName: string; text: string; time: string; image?: string;}
interface JoinRequest { id: string; userId: string; userName: string; }
interface SharedAssignment { id: string; title: string; subject: string; dueDate: string; }
interface Room { id: string; name: string; password?: string; adminId: string; members: string[]; pendingRequests: JoinRequest[]; messages: ChatMessage[]; sharedAssignments: SharedAssignment[]; }

interface AppData { 
  plans: LearningPlan[]; 
  tasks: Task[]; 
  assignments: Assignment[]; 
  timetable: Record<string, TimetableItem[]>; 
  events: CalendarEvent[]; 
  reflections: Record<string, boolean>; 
  totalFocusTime: number; 
  rooms: Room[]; 
  userProfile?: {          // ← ここから追加
    nickname: string;
    avatarBase64: string;
  };
}

const SUBJECT_OPTIONS = ["現国", "言文", "数Ⅰ", "数A", "英コミ", "論表", "化基", "生基", "物基", "地総", "歴総", "芸術", "保健", "学活", "計画", "その他"];
const SUBJECT_COLORS: Record<string, string> = { "現国": "#ef4444", "言文": "#f97316", "数Ⅰ": "#3b82f6", "数A": "#0ea5e9", "英コミ": "#10b981", "論表": "#14b8a6", "化基": "#8b5cf6", "生基": "#22c55e", "物基": "#6366f1", "地総": "#d946ef", "歴総": "#ec4899", "芸術": "#f43f5e", "保健": "#eab308", "学活": "#64748b", "計画": "#f59e0b", "その他": "#94a3b8" };
const TASK_TYPE_OPTIONS = ["予習", "授業", "復習", "実技"];
const WEEKDAYS_ONLY: Weekday[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

const TIMETABLE_TIMES = ["08:50〜09:35", "09:45〜10:30", "10:40〜11:25", "11:35〜12:20", "13:05〜13:50", "14:00〜14:45", "14:55〜15:40"];
const EMPTY_TIMETABLE: Record<string, TimetableItem[]> = WEEKDAYS_ONLY.reduce((acc, day) => {
  acc[day] = Array.from({length: 7}, (_, i) => ({ period: i+1, time: TIMETABLE_TIMES[i], subject: "", taskTypes: [] }));
  return acc;
}, {} as Record<string, TimetableItem[]>);

const INITIAL_DATA: AppData = { plans: [], tasks: [], assignments: [], timetable: EMPTY_TIMETABLE, events: [], reflections: {}, totalFocusTime: 0, rooms: [] };

const getTodayString = () => new Date().toLocaleDateString("en-CA");
const addDays = (dateStr: string, days: number) => { const d = new Date(dateStr); d.setDate(d.getDate() + days); return d.toLocaleDateString("en-CA"); };

const sanitizeData = (data: any): AppData => {
  if (!data || typeof data !== 'object') return INITIAL_DATA;
  return {
    plans: Array.isArray(data.plans) ? data.plans.map((p: any) => ({
      id: String(p?.id || ''), name: String(p?.name || '無題'), imageBase64: p?.imageBase64 ? String(p.imageBase64) : undefined, totalVolume: Number(p?.totalVolume || 0), unit: String(p?.unit || 'ページ'), startDate: String(p?.startDate || getTodayString()), endDate: String(p?.endDate || getTodayString()), dailyQuota: Number(p?.dailyQuota || 0), progress: Number(p?.progress || 0)
    })) : [],
    tasks: Array.isArray(data.tasks) ? data.tasks.map((t: any) => ({
      id: String(t?.id || ''), subject: String(t?.subject || 'その他'), title: String(t?.title || '無題'), volume: Number(t?.volume || 0), unit: String(t?.unit || ''), duration: Number(t?.duration || 0), isReview: Boolean(t?.isReview), reviewStage: t?.reviewStage ? String(t.reviewStage) : undefined, completed: Boolean(t?.completed), targetDate: String(t?.targetDate || getTodayString()), planId: t?.planId ? String(t.planId) : undefined, isPlanQuota: Boolean(t?.isPlanQuota)
    })) : [],
    assignments: Array.isArray(data.assignments) ? data.assignments.map((a: any) => ({
      id: String(a?.id || ''), title: String(a?.title || '無題'), subject: String(a?.subject || 'その他'), dueDate: String(a?.dueDate || getTodayString()), completed: Boolean(a?.completed), isShared: Boolean(a?.isShared), roomName: a?.roomName ? String(a.roomName) : undefined
    })) : [],
    timetable: (data.timetable && typeof data.timetable === 'object') ? 
      WEEKDAYS_ONLY.reduce((acc, day) => {
        acc[day] = Array.isArray(data.timetable[day]) ? data.timetable[day].map((item: any, i: number) => ({ period: Number(item?.period || i+1), time: String(item?.time || TIMETABLE_TIMES[i]), subject: String(item?.subject || ''), taskTypes: Array.isArray(item?.taskTypes) ? item.taskTypes.map(String) : [] })) : EMPTY_TIMETABLE[day]; return acc;
      }, {} as Record<string, TimetableItem[]>) : EMPTY_TIMETABLE,
    events: Array.isArray(data.events) ? data.events.map((e: any) => ({ id: String(e?.id || ''), date: String(e?.date || getTodayString()), title: String(e?.title || '予定'), type: (e?.type === "event" || e?.type === "goal" || e?.type === "assignment") ? e.type : "event" })) : [],
    reflections: (data.reflections && typeof data.reflections === 'object') ? Object.entries(data.reflections).reduce((acc, [k, v]) => { acc[String(k)] = Boolean(v); return acc; }, {} as Record<string, boolean>) : {},
    totalFocusTime: Number(data.totalFocusTime || 0),
    rooms: Array.isArray(data.rooms) ? data.rooms.map((r: any) => ({
      ...r, sharedAssignments: Array.isArray(r.sharedAssignments) ? r.sharedAssignments : []
    })) : [],
   userProfile: data.userProfile ? {
          nickname: String(data.userProfile.nickname || "ユーザー"),
          avatarBase64: String(data.userProfile.avatarBase64 || "")
        } : { nickname: "ユーザー", avatarBase64: "" }
  };
};

// -------------------------------------------------------------
// SVG ICONS
// -------------------------------------------------------------
const Icons = {
  Home: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" /></svg>,
  Plan: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75c.621 0 1.125.504 1.125 1.125v1.875c0 .621-.504 1.125-1.125 1.125H5.625A1.125 1.125 0 014.5 7.5V5.625c0-.621.504-1.125 1.125-1.125z" /></svg>,
  Assignment: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" /></svg>,
  Schedule: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>,
  Calendar: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>,
  Focus: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" /></svg>,
  Settings: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>,
  Social: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" /></svg>,
  Send: () => <svg className="w-4 h-4 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" /></svg>,
  LogOut: () => <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" /></svg>,
  Trash: () => <svg className="w-4 h-4 text-neutral-400 hover:text-red-500 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg>,
  Edit: () => <svg className="w-4 h-4 text-neutral-400 hover:text-blue-500 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" /></svg>,
  Alert: () => <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>,
  Check: () => <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>,
  Play: () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>,
  Close: () => <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>,
  Clock: () => <svg className="w-4 h-4 inline-block -translate-y-0.5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>,
  Target: () => <svg className="w-4 h-4 inline-block -translate-y-0.5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.042 21.672L13.684 16.6m0 0l-2.51 2.225.569-9.47 5.227 7.917-3.286-.672zm-7.518-.267A8.25 8.25 0 1120.25 10.5M8.288 14.212A5.25 5.25 0 1117.25 10.5" /></svg>,
  Warning: () => <svg className="w-4 h-4 inline-block -translate-y-0.5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>,
  User: () => <svg className="w-5 h-5 md:w-5 md:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>,
  Bell: () => <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" /></svg>
};

// -------------------------------------------------------------
// MAIN APP COMPONENT
// -------------------------------------------------------------
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [appData, setAppData] = useState<AppData>(INITIAL_DATA);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("home");
  
  // Modals
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isAssignmentModalOpen, setIsAssignmentModalOpen] = useState(false);
  const [isReflectionModalOpen, setIsReflectionModalOpen] = useState(false);
  const [isCalendarEventModalOpen, setIsCalendarEventModalOpen] = useState(false);
  // Forms
  const [authForm, setAuthForm] = useState({ email: "", password: "", isRegister: false });
  const [authError, setAuthError] = useState("");
  const [planForm, setPlanForm] = useState({ name: "", volume: 100, unit: "ページ", start: getTodayString(), end: getTodayString(), image: "" });
  const [taskForm, setTaskForm] = useState({ subject: "現国", title: "", volume: 1, unit: "ページ", duration: 15, targetDate: getTodayString(), planId: "" });
  const [assignmentForm, setAssignmentForm] = useState({ title: "", subject: "現国", dueDate: getTodayString() });
  const [reflectionText, setReflectionText] = useState<{ [period: number]: string }>({});
  const [calendarEventForm, setCalendarEventForm] = useState({ date: getTodayString(), title: "" });
  const [activeDay, setActiveDay] = useState<Weekday>("Monday");
  const [profileForm, setProfileForm] = useState({ nickname: "", avatarBase64: "" });
  // ソーシャル（チャット）用State
  const [socialState, setSocialState] = useState<{
    activeRoom: Room | null;
    joinForm: { name: string; pass: string };
    createForm: { name: string; pass: string };
    messageInput: string;
    waitingForApproval: boolean;
  }>({
    activeRoom: null,
    joinForm: { name: "", pass: "" },
    createForm: { name: "", pass: "" },
    messageInput: "",
    waitingForApproval: false,
  });
  const [isSharedAssignmentModalOpen, setIsSharedAssignmentModalOpen] = useState(false);
  const [sharedAssignmentForm, setSharedAssignmentForm] = useState({ title: "", subject: "現国", dueDate: getTodayString() });
  const chatScrollRef = useRef<HTMLDivElement>(null);
const [chatImagePreview, setChatImagePreview] = useState<string | null>(null);
  // Focus Mode Timer State
  const [focusTargetTask, setFocusTargetTask] = useState<Task | null>(null);
  const [focusMode, setFocusMode] = useState<"pomodoro" | "stopwatch">("pomodoro");
  const [isFocusing, setIsFocusing] = useState(false);
  const [elapsedTime, setElapsedTime] = useState(0); // seconds
  const accumulatedTimeRef = useRef(0);
  const startTimeRef = useRef(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  
  // 振り返り用State
  const [reflectionInput, setReflectionInput] = useState({ time: 0, progress: 0, memo: "" });

  // ネイティブ通知（バックグラウンド通知）用 State & Refs
  const [notificationPermission, setNotificationPermission] = useState<string>("default");
  const notifiedClassesRef = useRef<Set<string>>(new Set());
  const notifiedAlertsRef = useRef<Set<string>>(new Set());
  const prevRoomsRef = useRef<Room[]>([]);

  const appDataRef = useRef(appData);
  useEffect(() => { appDataRef.current = appData; }, [appData]);

  const todayStr = getTodayString();
  const dateObj = new Date();
  const dayOfWeekStr = ["日", "月", "火", "水", "木", "金", "土"][dateObj.getDay()];
  const currentWeekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dateObj.getDay()] as Weekday;

  // 現在のユーザー情報を取得しやすくするための変数
  const currentUserId = user ? user.uid : "guest_user";
  const currentUserName = user ? (user.displayName || user.email?.split("@")[0] || "ユーザー") : "ゲスト";

  // --- Tab Change Handler ---
  const handleTabChange = (tab: TabType) => {
    if (activeTab === "focus" && tab !== "focus" && isFocusing) {
      pauseFocusTimer();
    }
    setActiveTab(tab);
  };

  // --- 通知の許可を要求する ---
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotificationPermission(Notification.permission);
    }
  }, []);

  const requestNotificationPermission = async () => {
    if (typeof window !== "undefined" && "Notification" in window) {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission === "granted") {
        new Notification("通知がオンになりました！", { body: "時間割の10分前や、課題・チャットの通知をお知らせします。" });
      }
    }
  };

  // --- バックグラウンド通知：授業開始の10分前をチェック ---
  useEffect(() => {
    if (notificationPermission !== "granted") return;
    const checkTimetableForNotification = () => {
      const now = new Date();
      const currentDay = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][now.getDay()] as Weekday;
      if (!WEEKDAYS_ONLY.includes(currentDay)) return;
      const todaysClasses = appData.timetable[currentDay];
      if (!todaysClasses) return;

      todaysClasses.forEach(item => {
        if (!item.subject) return;
        const startStr = item.time.split("〜")[0];
        if (!startStr) return;
        
        const [startH, startM] = startStr.split(":").map(Number);
        const classTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), startH, startM, 0);
        const diffMs = classTime.getTime() - now.getTime();
        const diffMinutes = Math.floor(diffMs / 60000);
        const notifKey = `${getTodayString()}_${item.period}`;

        if (diffMinutes === 10 && !notifiedClassesRef.current.has(notifKey)) {
          new Notification(`もうすぐ ${item.period}限目 (${item.subject})`, {
            body: `次の授業「${item.subject}」が10分後に始まります！`,
          });
          notifiedClassesRef.current.add(notifKey);
        }
      });
    };
    checkTimetableForNotification();
    const interval = setInterval(checkTimetableForNotification, 60000);
    return () => clearInterval(interval);
  }, [appData.timetable, notificationPermission]);

  // --- バックグラウンド通知：チャットの新規メッセージ ---
  useEffect(() => {
    if (notificationPermission !== "granted") return;
    const prevRooms = prevRoomsRef.current;
    const currentRooms = appData.rooms || [];

    currentRooms.forEach(currentRoom => {
      // 自分が参加していない部屋はスキップ
      if (!currentRoom.members.includes(currentUserId)) return;

      const prevRoom = prevRooms.find(r => r.id === currentRoom.id);
      const currentMessages = currentRoom.messages || [];
      const prevMessages = prevRoom ? prevRoom.messages || [] : [];

      // メッセージが増えていたら通知
      if (currentMessages.length > prevMessages.length) {
        const newMessages = currentMessages.slice(prevMessages.length);
        newMessages.forEach(msg => {
          // 自分が送ったメッセージは通知しない
          if (msg.senderId !== currentUserId) {
            new Notification(`${currentRoom.name} - ${msg.senderName}`, {
              body: msg.text,
            });
          }
        });
      }
    });
    prevRoomsRef.current = currentRooms;
  }, [appData.rooms, notificationPermission, currentUserId]);


  // --- Auth & Data Sync ---
  useEffect(() => {
    if (!firebaseActive || !auth) { setDataLoaded(true); return; }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => setUser(currentUser));
    return () => unsubscribe();
  }, []);

  const storageKey = useMemo(() => user ? `ebinghausser_data_${user.uid}` : "ebinghausser_data_guest", [user]);

  useEffect(() => {
    if (user && db) {
      const docRef = doc(db, "artifacts", "ebinghausser", "users", user.uid, "appData", "main");
      const unsub = onSnapshot(docRef, (snapshot) => {
        if (snapshot.exists()) setAppData(sanitizeData(snapshot.data()));
        else setAppData(INITIAL_DATA);
        setDataLoaded(true);
      }, (err) => {
        console.error("Firestore sync error", err);
        loadLocal();
      });
      return () => unsub();
    } else {
      loadLocal();
    }
  }, [user]);

  const loadLocal = () => {
    try {
      const savedData = localStorage.getItem(storageKey);
      if (savedData) setAppData(sanitizeData(JSON.parse(savedData)));
      else setAppData(INITIAL_DATA);
    } catch (e) { setAppData(INITIAL_DATA); }
    setDataLoaded(true);
  };

  const saveData = async (newData: AppData) => {
    const safeData = sanitizeData(newData);
    setAppData(safeData);
    if (user && db) {
      try { await setDoc(doc(db, "artifacts", "ebinghausser", "users", user.uid, "appData", "main"), safeData); } catch(e) {}
    } else {
      localStorage.setItem(storageKey, JSON.stringify(safeData));
    }
  };

  const factoryResetData = () => {
    if(confirm("【警告】すべてのデータを初期化しますか？")) { saveData(INITIAL_DATA); window.location.reload(); }
  };

  // --- Focus Timer Logic ---
  const startFocusTimer = () => {
    setIsFocusing(true);
    startTimeRef.current = Date.now();
    timerRef.current = setInterval(() => {
      const now = Date.now();
      const newElapsed = accumulatedTimeRef.current + Math.floor((now - startTimeRef.current) / 1000);
      setElapsedTime(newElapsed);
      if (focusMode === "pomodoro" && newElapsed >= 25 * 60) {
        pauseFocusTimer(newElapsed);
      }
    }, 500);
  };

  const pauseFocusTimer = (forceElapsed?: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    setIsFocusing(false);
    
    const now = Date.now();
    const sessionSeconds = Math.floor((now - startTimeRef.current) / 1000);
    accumulatedTimeRef.current += sessionSeconds;
    
    const finalElapsed = forceElapsed ?? accumulatedTimeRef.current;
    setElapsedTime(finalElapsed);
    
    const currentAppData = appDataRef.current;
    saveData({ ...currentAppData, totalFocusTime: (currentAppData.totalFocusTime || 0) + sessionSeconds });
  };

  const toggleFocusTimer = () => {
    if (isFocusing) pauseFocusTimer();
    else startFocusTimer();
  };

  const resetFocusTimer = () => {
    if (isFocusing) pauseFocusTimer();
    accumulatedTimeRef.current = 0;
    setElapsedTime(0);
  };

  const startFocusWithTask = (t: Task) => {
    setFocusTargetTask(t);
    handleTabChange("focus");
  };

  const endFocusAndReflect = () => {
    pauseFocusTimer();
    setReflectionInput({ time: Math.floor(elapsedTime / 60), progress: focusTargetTask?.volume || 0, memo: "" });
    setIsReflectionModalOpen(true);
  };

  const saveReflectionTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (focusTargetTask) {
       toggleTask(focusTargetTask, true);
    }
    setIsReflectionModalOpen(false);
    setFocusTargetTask(null);
    resetFocusTimer();
    handleTabChange("home");
  };

  // --- Background Pause Logic ---
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsFocusing(prev => {
          if (prev) {
            if (timerRef.current) clearInterval(timerRef.current);
            const now = Date.now();
            const sessionSeconds = Math.floor((now - startTimeRef.current) / 1000);
            accumulatedTimeRef.current += sessionSeconds;
            setElapsedTime(accumulatedTimeRef.current);
            saveData({ ...appDataRef.current, totalFocusTime: (appDataRef.current.totalFocusTime || 0) + sessionSeconds });
            return false;
          }
          return prev;
        });
      }
    };
    const handleBeforeUnload = () => {
      if (isFocusing) {
        const now = Date.now();
        const sessionSeconds = Math.floor((now - startTimeRef.current) / 1000);
        const currentAppData = appDataRef.current;
        const newData = { ...currentAppData, totalFocusTime: (currentAppData.totalFocusTime || 0) + sessionSeconds };
        localStorage.setItem(storageKey, JSON.stringify(sanitizeData(newData)));
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => { document.removeEventListener("visibilitychange", handleVisibilityChange); window.removeEventListener("beforeunload", handleBeforeUnload); };
  }, [isFocusing, storageKey]);

  // --- 計画の毎日のノルマ自動タスク化 ---
  useEffect(() => {
    if (!dataLoaded) return;
    let modified = false;
    let newTasks = [...(appData.tasks || [])];
    const todayTime = new Date(todayStr).getTime();

    (appData.plans || []).forEach(plan => {
      const startTime = new Date(plan.startDate).getTime();
      const endTime = new Date(plan.endDate).getTime();
      
      if (todayTime >= startTime && todayTime <= endTime && plan.progress < plan.totalVolume) {
        const expectedId = `t_plan_quota_${plan.id}_${todayStr}`;
        const exists = newTasks.some(t => t.id === expectedId);
        if (!exists) {
          newTasks.push({
            id: expectedId, subject: "計画", title: `【本日のノルマ】${plan.name}`,
            volume: plan.dailyQuota, unit: plan.unit, duration: 30,
            isReview: false, completed: false, targetDate: todayStr, planId: plan.id, isPlanQuota: true
          });
          modified = true;
        }
      }
    });
    if (modified) saveData({ ...appData, tasks: newTasks });
  }, [dataLoaded, todayStr]);

  // --- Authentication ---
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setAuthError("");
    if (!auth) return;
    try {
      if (authForm.isRegister) await createUserWithEmailAndPassword(auth, authForm.email, authForm.password);
      else await signInWithEmailAndPassword(auth, authForm.email, authForm.password);
      setIsAuthModalOpen(false); setAuthForm({ email: "", password: "", isRegister: false });
    } catch (err: any) { setAuthError("メールかパスワードが違います。"); }
  };
  const handleLogout = async () => { if (auth) await signOut(auth); };
 
  // --- Data Mutations ---
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => { setPlanForm({ ...planForm, image: ev.target?.result as string }); };
      reader.readAsDataURL(file);
    }
  };

  const openPlanModal = (plan?: LearningPlan) => {
    if (plan) {
      setEditingPlanId(plan.id);
      setPlanForm({ name: plan.name, volume: plan.totalVolume, unit: plan.unit, start: plan.startDate, end: plan.endDate, image: plan.imageBase64 || "" });
    } else {
      setEditingPlanId(null);
      setPlanForm({ name: "", volume: 100, unit: "ページ", start: todayStr, end: todayStr, image: "" });
    }
    setIsPlanModalOpen(true);
  };

  const savePlan = (e: React.FormEvent) => {
    e.preventDefault();
    const start = new Date(planForm.start); const end = new Date(planForm.end);
    const diffDays = Math.max(1, Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 3600 * 24)));
    const quota = Math.ceil(planForm.volume / diffDays);
    
    let updatedPlans = [...(appData.plans || [])];
    if (editingPlanId) {
      updatedPlans = updatedPlans.map(p => p.id === editingPlanId ? { ...p, name: planForm.name, imageBase64: planForm.image, totalVolume: planForm.volume, unit: planForm.unit, startDate: planForm.start, endDate: planForm.end, dailyQuota: quota } : p);
    } else {
      const newPlan: LearningPlan = { id: "p_" + Date.now(), name: planForm.name, imageBase64: planForm.image, totalVolume: planForm.volume, unit: planForm.unit, startDate: planForm.start, endDate: planForm.end, dailyQuota: quota, progress: 0 };
      updatedPlans.push(newPlan);
    }
    saveData({ ...appData, plans: updatedPlans });
    setIsPlanModalOpen(false);
  };

  const createTask = (e: React.FormEvent) => {
    e.preventDefault();
    const newTask: Task = { id: "t_" + Date.now(), subject: String(taskForm.subject), title: String(taskForm.title), volume: taskForm.volume, unit: String(taskForm.unit), duration: taskForm.duration, isReview: false, completed: false, targetDate: String(taskForm.targetDate), planId: taskForm.planId || undefined };
    saveData({ ...appData, tasks: [...(appData.tasks || []), newTask] });
    setIsTaskModalOpen(false); setTaskForm({ ...taskForm, title: "", volume: 1 });
  };
  const handleSaveProfile = (e: React.FormEvent) => {
      e.preventDefault();
      saveData({
          ...appData,
          userProfile: {
              nickname: profileForm.nickname,
              avatarBase64: profileForm.avatarBase64
          }
      });
      alert("プロフィールを保存しました！");
      handleTabChange("home"); // 保存したらホームに戻る
  };

  const toggleTask = (t: Task, forceComplete?: boolean) => {
    const isNowCompleted = forceComplete !== undefined ? forceComplete : !t.completed;
    let newTasks = [...(appData.tasks || [])];
    let updatedPlans = [...(appData.plans || [])];

    if (t.isPlanQuota && !newTasks.some(task => task.id === t.id)) {
      newTasks.push({ ...t, completed: isNowCompleted });
    } else {
      newTasks = newTasks.map(task => task.id === t.id ? { ...task, completed: isNowCompleted } : task);
    }
    
    if (t.planId) {
       updatedPlans = updatedPlans.map(p => {
          if (p.id === t.planId) {
             const change = isNowCompleted ? t.volume : -t.volume;
             return { ...p, progress: Math.max(0, p.progress + change) };
          }
          return p;
       });
    }
    
    if (isNowCompleted && !t.isReview && !t.isPlanQuota) {
       const intervals = [{ days: 1, label: "1日後" }, { days: 7, label: "1週間後" }, { days: 30, label: "1ヶ月後" }];
       intervals.forEach(inv => {
          newTasks.push({
             id: `t_ebb_${t.id}_${inv.days}`, subject: t.subject, title: `[復習] ${t.title}`, volume: t.volume, unit: t.unit, duration: Math.max(5, Math.floor(t.duration / 2)), isReview: true, reviewStage: inv.label, completed: false, targetDate: addDays(todayStr, inv.days), planId: t.planId ? String(t.planId) : undefined
          });
       });
    }
    saveData({ ...appData, tasks: newTasks, plans: updatedPlans });
  };

  const deleteTask = (id: string) => saveData({ ...appData, tasks: (appData.tasks || []).filter(t => t.id !== id) });
  const deletePlan = (id: string) => saveData({ ...appData, plans: (appData.plans || []).filter(p => p.id !== id) });

  const createAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    const newAss: Assignment = { id: "a_" + Date.now(), title: String(assignmentForm.title), subject: String(assignmentForm.subject), dueDate: String(assignmentForm.dueDate), completed: false };
    saveData({ ...appData, assignments: [...(appData.assignments || []), newAss] });
    setIsAssignmentModalOpen(false); setAssignmentForm({ title: "", subject: "現国", dueDate: todayStr });
  };

  // 個人課題と共有課題を統合して表示用にする
  const displayAssignments = useMemo(() => {
    const personal = [...(appData.assignments || [])];
    const myRooms = (appData.rooms || []).filter(r => r.members.includes(currentUserId));
    
    myRooms.forEach(room => {
      (room.sharedAssignments || []).forEach(sa => {
        // すでに個人の履歴（完了状態など）があるか
        const existingIdx = personal.findIndex(a => a.id === sa.id);
        if (existingIdx === -1) {
          personal.push({
            id: sa.id,
            title: sa.title,
            subject: sa.subject,
            dueDate: sa.dueDate,
            completed: false,
            isShared: true,
            roomName: room.name
          });
        } else {
          personal[existingIdx].isShared = true;
          personal[existingIdx].roomName = room.name;
        }
      });
    });
    return personal.sort((a,b) => a.dueDate.localeCompare(b.dueDate));
  }, [appData.assignments, appData.rooms, currentUserId]);

  const toggleAssignment = (a: Assignment) => {
    let updated = [...(appData.assignments || [])];
    const existingIndex = updated.findIndex(item => item.id === a.id);
    
    if (existingIndex >= 0) {
      updated[existingIndex].completed = !updated[existingIndex].completed;
    } else {
      // 共有課題で個人の記録がない場合は、完了として新規追加する
      updated.push({ ...a, completed: true });
    }
    saveData({ ...appData, assignments: updated });
  };

  const deleteAssignment = (a: Assignment) => {
    if (a.isShared) {
      alert("共有課題は削除できません（管理者が削除する必要があります）。");
      return;
    }
    saveData({ ...appData, assignments: (appData.assignments || []).filter(item => item.id !== a.id) });
  };

  const updateTimetable = (day: string, index: number, field: "subject", value: string) => {
    const updated = { ...(appData.timetable || EMPTY_TIMETABLE) };
    updated[day] = [...(updated[day] || [])];
    updated[day][index] = { ...updated[day][index], [field]: String(value) };
    saveData({ ...appData, timetable: updated });
  };
  const toggleTimetableTaskType = (day: string, index: number, type: string) => {
    const updated = { ...(appData.timetable || EMPTY_TIMETABLE) };
    updated[day] = [...(updated[day] || [])];
    const currentTypes = updated[day][index].taskTypes || [];
    updated[day][index].taskTypes = currentTypes.includes(type) ? currentTypes.filter(t => t !== type) : [...currentTypes, type];
    saveData({ ...appData, timetable: updated });
  };

  const addCalendarEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const newEv: CalendarEvent = { id: "ev_" + Date.now(), date: String(calendarEventForm.date), title: String(calendarEventForm.title), type: "event" };
    saveData({ ...appData, events: [...(appData.events || []), newEv] });
    setCalendarEventForm({ date: todayStr, title: "" });
  };
  const deleteCalendarEvent = (id: string) => saveData({ ...appData, events: (appData.events || []).filter(e => e.id !== id) });

  const submitReflection = (periodIndex: number, subject: string, hasReview: boolean) => {
    const refKey = `${todayStr}_${periodIndex}`;
    let newTasks = [...(appData.tasks || [])];
    const safeReflections = appData.reflections || {};
    
    if (hasReview && !safeReflections[refKey]) {
      const intervals = [{ days: 1, label: "1日後" }, { days: 7, label: "1週間後" }, { days: 30, label: "1ヶ月後" }];
      intervals.forEach(d => {
        newTasks.push({ id: `t_ebb_class_${Date.now()}_${d.days}`, subject: String(subject), title: `「${String(subject)}」授業の要点復習`, volume: 1, unit: "回", duration: 15, isReview: true, reviewStage: d.label, completed: false, targetDate: addDays(todayStr, d.days) });
      });
    }
    saveData({ ...appData, tasks: newTasks, reflections: { ...safeReflections, [refKey]: true } });
    setReflectionText(prev => { const n = { ...prev }; delete n[periodIndex]; return n; });
  };

  // --- ソーシャル（チャット・部屋）機能 ---
  useEffect(() => {
    if (socialState.waitingForApproval) {
      const myRoom = (appData.rooms || []).find(r => r.members.includes(currentUserId) && r.id !== socialState.activeRoom?.id);
      if (myRoom) {
         setSocialState(prev => ({ ...prev, activeRoom: myRoom, waitingForApproval: false }));
         alert(`「${myRoom.name}」への入室が承認されました！`);
      }
    }
  }, [appData.rooms, socialState.waitingForApproval, currentUserId]);

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const { name, pass } = socialState.joinForm;
    const targetRoom = (appData.rooms || []).find(r => r.name === name && r.password === pass);
    
    if (targetRoom) {
      if (targetRoom.adminId === currentUserId || targetRoom.members.includes(currentUserId)) {
        setSocialState(prev => ({ ...prev, activeRoom: targetRoom, joinForm: { name: "", pass: "" }, waitingForApproval: false }));
      } else {
        const newReq: JoinRequest = { id: "req_" + Date.now(), userId: currentUserId, userName: currentUserName };
        const updatedRoom = { ...targetRoom, pendingRequests: [...(targetRoom.pendingRequests || []), newReq] };
        const updatedRooms = (appData.rooms || []).map(r => r.id === updatedRoom.id ? updatedRoom : r);
        saveData({ ...appData, rooms: updatedRooms });
        setSocialState(prev => ({ ...prev, joinForm: { name: "", pass: "" }, waitingForApproval: true }));
      }
    } else {
      alert("部屋の名前かパスワードが間違っています。");
    }
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const { name, pass } = socialState.createForm;
    if (!name || !pass) return;
    const newRoom: Room = { 
      id: "r" + Date.now(), name, password: pass, adminId: currentUserId, members: [currentUserId], pendingRequests: [], messages: [], sharedAssignments: []
    };
    saveData({ ...appData, rooms: [...(appData.rooms || []), newRoom] });
    setSocialState(prev => ({ ...prev, activeRoom: newRoom, createForm: { name: "", pass: "" } }));
  };

  const approveRequest = (roomId: string, reqId: string) => {
    const room = (appData.rooms || []).find(r => r.id === roomId);
    if (!room) return;
    const req = room.pendingRequests.find(r => r.id === reqId);
    if (!req) return;
    
    const updatedRoom = { ...room, members: [...room.members, req.userId], pendingRequests: room.pendingRequests.filter(r => r.id !== reqId) };
    saveData({ ...appData, rooms: (appData.rooms || []).map(r => r.id === roomId ? updatedRoom : r) });
    if (socialState.activeRoom?.id === roomId) setSocialState(prev => ({ ...prev, activeRoom: updatedRoom }));
  };

  const rejectRequest = (roomId: string, reqId: string) => {
    const room = (appData.rooms || []).find(r => r.id === roomId);
    if (!room) return;
    const updatedRoom = { ...room, pendingRequests: room.pendingRequests.filter(r => r.id !== reqId) };
    saveData({ ...appData, rooms: (appData.rooms || []).map(r => r.id === roomId ? updatedRoom : r) });
    if (socialState.activeRoom?.id === roomId) setSocialState(prev => ({ ...prev, activeRoom: updatedRoom }));
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();

    // 738行目：set を取って「chatImagePreview」だけにしました
    if ((!socialState.messageInput.trim() && !chatImagePreview) || !socialState.activeRoom) return;

    const newMsg: ChatMessage = {
      id: "m" + Date.now(),
      senderId: currentUserId,
      senderName: currentUserName,
      text: socialState.messageInput,
      // 745行目：ここも「set」を取って「chatImagePreview」にしました
      image: chatImagePreview || undefined,
      time: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    };

    const updatedRoom = { ...socialState.activeRoom, messages: [...socialState.activeRoom.messages, newMsg] };
    const updatedRooms = (appData.rooms || []).map(r => r.id === updatedRoom.id ? updatedRoom : r);
    saveData({ ...appData, rooms: updatedRooms });
    setSocialState(prev => ({ ...prev, activeRoom: updatedRoom, messageInput: "" }));

    setChatImagePreview(null);
  };

  // --- 管理者による共有課題の作成 ---
  const createSharedAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socialState.activeRoom) return;

    const newAss: SharedAssignment = {
      id: "sa_" + Date.now(),
      title: String(sharedAssignmentForm.title),
      subject: String(sharedAssignmentForm.subject),
      dueDate: String(sharedAssignmentForm.dueDate)
    };

    const sysMsg: ChatMessage = {
      id: "m" + Date.now(),
      senderId: "system",
      senderName: "システム",
      text: `📢 【共有課題が追加されました】\n「${newAss.title}」\n提出期限: ${newAss.dueDate}`,
      time: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    };

    const updatedRoom = {
      ...socialState.activeRoom,
      sharedAssignments: [...(socialState.activeRoom.sharedAssignments || []), newAss],
      messages: [...(socialState.activeRoom.messages || []), sysMsg]
    };

    const updatedRooms = (appData.rooms || []).map(r => r.id === updatedRoom.id ? updatedRoom : r);
    saveData({ ...appData, rooms: updatedRooms });
    
    setIsSharedAssignmentModalOpen(false);
    setSharedAssignmentForm({ title: "", subject: "現国", dueDate: todayStr });
    setSocialState(prev => ({ ...prev, activeRoom: updatedRoom }));
  };

  useEffect(() => {
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [socialState.activeRoom?.messages]);


  // --- Calculations & Notifications ---
  const safeTasks = appData.tasks || [];
  
  const displayTodaysTasks = useMemo(() => {
    let tasks = [...safeTasks.filter(t => t.targetDate === todayStr)];
    const todayTime = new Date(todayStr).getTime();
    
    (appData.plans || []).forEach(plan => {
      const startTime = new Date(plan.startDate).getTime();
      const endTime = new Date(plan.endDate).getTime();
      if (todayTime >= startTime && todayTime <= endTime && plan.progress < plan.totalVolume) {
        const expectedId = `t_plan_quota_${plan.id}_${todayStr}`;
        if (!tasks.some(t => t.id === expectedId)) {
          tasks.unshift({
            id: expectedId, subject: "計画", title: `【ノルマ】${plan.name}`,
            volume: plan.dailyQuota, unit: plan.unit, duration: 30,
            isReview: false, completed: false, targetDate: todayStr, planId: plan.id, isPlanQuota: true
          });
        }
      }
    });
    return tasks;
  }, [safeTasks, appData.plans, todayStr]);

  const completedTasks = displayTodaysTasks.filter(t => t.completed);
  const progressPercentage = displayTodaysTasks.length > 0 ? Math.round((completedTasks.length / displayTodaysTasks.length) * 100) : 0;
  const estimatedTime = displayTodaysTasks.filter(t => !t.completed).reduce((acc, t) => acc + t.duration, 0);
  const nextTask = displayTodaysTasks.find(t => !t.completed);

  const retentionRate = useMemo(() => {
    const baseTasks = safeTasks.filter(t => !t.isReview && !t.isPlanQuota && t.completed);
    if (baseTasks.length === 0) return 0;
    let totalRate = 0;
    baseTasks.forEach(task => {
      const diffTime = new Date(todayStr).getTime() - new Date(task.targetDate).getTime();
      const t = Math.max(0, diffTime / (1000 * 3600 * 24)); 
      const reviewCount = safeTasks.filter(r => r.isReview && r.id.startsWith(`t_ebb_${task.id}`) && r.completed).length;
      let S = 1.0;
      if (reviewCount === 1) S = 3.0;
      if (reviewCount === 2) S = 7.0;
      if (reviewCount >= 3) S = 21.0;
      const rate = Math.exp(-t / S) * 100;
      totalRate += rate;
    });
    const avg = totalRate / baseTasks.length;
    return isNaN(avg) ? 0 : Math.max(1, Math.min(100, Math.round(avg)));
  }, [safeTasks, todayStr]);

  const taskMinutes = completedTasks.reduce((acc, t) => acc + t.duration, 0);
  const totalLearningMinutes = Math.floor((appData.totalFocusTime || 0) / 60) + taskMinutes;
  
  const allCompletedTaskMinutes = safeTasks.filter(t=>t.completed).reduce((acc, t) => acc + t.duration, 0);
  const totalAllLearningMinutes = Math.floor((appData.totalFocusTime || 0) / 60) + allCompletedTaskMinutes;
  const totalAllLearningHours = (totalAllLearningMinutes / 60).toFixed(1);

  const subjectTimeMap = completedTasks.reduce((acc, t) => { acc[t.subject] = (acc[t.subject] || 0) + t.duration; return acc; }, {} as Record<string, number>);
  const totalCompletedTime = Object.values(subjectTimeMap).reduce((a,b)=>a+b, 0);
  let chartOffsetAcc = 0;

  const notifications = useMemo(() => {
    const notifs: { type: "danger" | "warning" | "info", message: string }[] = [];
    const safeTimetable = appData.timetable || EMPTY_TIMETABLE;
    
    displayAssignments.forEach(a => {
      if (a.completed) return;
      const diffDays = Math.ceil((new Date(a.dueDate).getTime() - new Date(todayStr).getTime()) / (1000 * 3600 * 24));
      if (diffDays === 0) notifs.push({ type: "danger", message: `【本日締切】${a.isShared ? '(共有) ' : ''}課題「${String(a.title)}」の提出日です。` });
      else if (diffDays === 1) notifs.push({ type: "warning", message: `【明日締切】${a.isShared ? '(共有) ' : ''}課題「${String(a.title)}」の期限が迫っています。` });
    });

    const checkPreStudy = (daysAhead: number, label: string) => {
      const targetDateStr = addDays(todayStr, daysAhead);
      const targetDay = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(targetDateStr).getDay()] as Weekday;
      if (WEEKDAYS_ONLY.includes(targetDay)) {
        safeTimetable[targetDay]?.forEach(item => {
          if (item.subject && item.taskTypes && item.taskTypes.includes("予習")) {
            notifs.push({ type: "info", message: `【${label}】${targetDay.slice(0,3)}曜日の「${String(item.subject)}」の予習が必要です。` });
          }
        });
      }
    };
    checkPreStudy(1, "前日予習リマインド"); checkPreStudy(3, "3日前予習リマインド");

    const todayReviews = displayTodaysTasks.filter(t => t.isReview && !t.completed);
    if (todayReviews.length > 0) notifs.push({ type: "info", message: `【記憶連動】本日は ${todayReviews.length} 件の復習タスクが予定されています。` });

    return notifs;
  }, [displayAssignments, appData.timetable, displayTodaysTasks, todayStr]);

  // --- バックグラウンド通知：リマインダー用 ---
  useEffect(() => {
    if (notificationPermission !== "granted") return;
    
    notifications.forEach(n => {
      const notifKey = `${getTodayString()}_${n.message}`;
      if (!notifiedAlertsRef.current.has(notifKey)) {
        new Notification("Ebinghausser リマインド", {
          body: n.message,
          icon: "/favicon.ico"
        });
        notifiedAlertsRef.current.add(notifKey);
      }
    });
  }, [notifications, notificationPermission]);

  const allCalendarEvents = useMemo(() => {
    const combined: CalendarEvent[] = [...(appData.events || [])];
    (appData.plans || []).forEach(p => { combined.push({ id: `g_${p.id}`, date: p.endDate, title: `🎯 目標: ${String(p.name)}`, type: "goal" }); });
    displayAssignments.forEach(a => { if(!a.completed) combined.push({ id: `a_${a.id}`, date: a.dueDate, title: `⚠️ 課題: ${String(a.title)}`, type: "assignment" }); });
    return combined.sort((a,b) => a.date.localeCompare(b.date));
  }, [appData.events, appData.plans, displayAssignments]);

  const calendarDays = useMemo(() => {
    const today = new Date(todayStr); const year = today.getFullYear(); const month = today.getMonth();
    const firstDay = new Date(year, month, 1).getDay(); const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(new Date(year, month, i).toLocaleDateString("en-CA"));
    return days;
  }, [todayStr]);


  if (!dataLoaded) return <div className="min-h-screen flex items-center justify-center bg-[#FDFBF7]">LOADING WORKSPACE...</div>;

  // --- Navigation Labels ---
  const navItems: {id: TabType, label: string, icon: any}[] = [
    {id: "home", label: "ダッシュボード", icon: Icons.Home},
    {id: "plans", label: "学習計画", icon: Icons.Plan},
    {id: "assignments", label: "課題・提出物", icon: Icons.Assignment},
    {id: "timetable", label: "時間割設定", icon: Icons.Schedule},
    {id: "calendar", label: "カレンダー", icon: Icons.Calendar},
    {id: "focus", label: "集中モード", icon: Icons.Focus},
    {id: "social", label: "ソーシャル", icon: Icons.Social},
  ];

  // --- Focus Mode Render ---
  if (activeTab === "focus") {
    let displaySeconds = 0;
    if (focusMode === "pomodoro") {
      displaySeconds = Math.max(0, 25 * 60 - elapsedTime);
    } else {
      displaySeconds = elapsedTime;
    }
    
    const h = Math.floor(displaySeconds / 3600);
    const m = Math.floor((displaySeconds % 3600) / 60).toString().padStart(2, '0');
    const s = (displaySeconds % 60).toString().padStart(2, '0');
    const displayTime = focusMode === "stopwatch" && h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;

    return (
      <div className="min-h-screen bg-neutral-900 text-white flex flex-col items-center justify-center relative overflow-hidden fade-in-up">
        <style dangerouslySetInnerHTML={{__html: `
          @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+JP:wght@400;500;600;700&display=swap');
          body { font-family: 'Inter', 'Noto Sans JP', sans-serif; background-color: #171717; }
          .fade-in-up { animation: fadeInUp 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
          @keyframes fadeInUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        `}} />
        <div className={`absolute inset-0 bg-gradient-to-tr from-emerald-900/20 to-blue-900/20 transition-opacity duration-1000 ${isFocusing ? 'opacity-100' : 'opacity-30'}`}></div>
        
        <div className="absolute top-8 w-full px-8 flex justify-between items-center z-10">
          <button onClick={() => handleTabChange("home")} className="text-neutral-400 hover:text-white flex items-center gap-2 transition font-medium">
             <Icons.Close /> 戻る
          </button>
          {focusTargetTask && (
            <div className="bg-white/10 px-4 py-2 rounded-full backdrop-blur-md flex items-center gap-2 border border-white/10">
               <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
               <span className="text-xs font-semibold text-emerald-100">Focusing: {focusTargetTask.title}</span>
            </div>
          )}
        </div>

        <div className="z-10 text-center space-y-8 flex flex-col items-center mt-10">
           <div className="flex gap-2 bg-white/10 p-1.5 rounded-full mb-4 backdrop-blur-md">
             <button onClick={() => {if(!isFocusing) { setFocusMode("pomodoro"); resetFocusTimer(); }}} className={`px-6 py-2.5 rounded-full text-sm font-bold transition ${focusMode === "pomodoro" ? "bg-white text-neutral-900 shadow-md" : "text-neutral-300 hover:bg-white/20"}`}>ポモドーロ</button>
             <button onClick={() => {if(!isFocusing) { setFocusMode("stopwatch"); resetFocusTimer(); }}} className={`px-6 py-2.5 rounded-full text-sm font-bold transition ${focusMode === "stopwatch" ? "bg-white text-neutral-900 shadow-md" : "text-neutral-300 hover:bg-white/20"}`}>ストップウォッチ</button>
           </div>
           
           <h2 className="text-xl font-medium text-emerald-400 tracking-widest uppercase">SUPER FOCUS MODE</h2>
           <div className="text-[8rem] md:text-[12rem] font-light leading-none tracking-tighter tabular-nums text-white drop-shadow-2xl">{displayTime}</div>
           
           <div className="flex items-center gap-4">
              <button onClick={toggleFocusTimer} className={`px-12 py-4 rounded-full text-lg font-bold transition-all shadow-xl hover:scale-105 active:scale-95 ${isFocusing ? 'bg-red-500 text-white' : 'bg-white text-neutral-900'}`}>
                {isFocusing ? '一時停止' : '集中を開始する'}
              </button>
              
              <button onClick={endFocusAndReflect} className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center transition shadow-lg tooltip-wrapper relative group">
                <Icons.Check />
                <span className="absolute -top-10 scale-0 group-hover:scale-100 transition-all bg-white text-neutral-900 text-[10px] font-bold px-2 py-1 rounded shadow-lg whitespace-nowrap">完了して振り返る</span>
              </button>
              
              <button onClick={resetFocusTimer} disabled={isFocusing} className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed">
                <Icons.Close />
              </button>
           </div>
           
           <div className="bg-white/5 backdrop-blur-md border border-white/10 p-6 rounded-3xl max-w-md mx-auto mt-12">
              <h3 className="text-emerald-400 font-semibold mb-3 flex items-center justify-center gap-2"><Icons.Alert /> バックグラウンド対応</h3>
              <p className="text-sm text-neutral-300 leading-relaxed text-left font-medium">
                ブラウザを閉じたり、他のアプリを開いて画面が見えなくなった瞬間にタイマーは自動ストップし、そこまでの時間が総合学習時間に加算されます。
              </p>
           </div>
        </div>
      </div>
    );
  }

  // --- Main Dashboard Render ---
  return (
    <>
    <style dangerouslySetInnerHTML={{__html: `
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+JP:wght@400;500;600;700;800&display=swap');
      body { font-family: 'Inter', 'Noto Sans JP', sans-serif; background-color: #FDFBF7; color: #171717; }
      .fade-in-up { animation: fadeInUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
      @keyframes fadeInUp { from { opacity: 0; transform: translateY(15px); } to { opacity: 1; transform: translateY(0); } }
      ::-webkit-scrollbar { width: 6px; height: 6px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: #e5e5e5; border-radius: 10px; }
      ::-webkit-scrollbar-thumb:hover { background: #d4d4d4; }
      .hide-scrollbar::-webkit-scrollbar { display: none; }
      .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      .balloon-left::before { content: ""; position: absolute; top: 12px; left: -8px; border: 8px solid transparent; border-right-color: white; }
      .balloon-right::before { content: ""; position: absolute; top: 12px; right: -8px; border: 8px solid transparent; border-left-color: #85e249; }
      .balloon-system { border-radius: 12px; background: rgba(0,0,0,0.15); color: white; padding: 8px 16px; font-size: 11px; font-weight: 500; text-align: center; }
    `}} />
    <div className="min-h-screen bg-[#FDFBF7] text-neutral-800 flex flex-col md:flex-row antialiased pb-20 md:pb-0">
      
      {/* SIDEBAR (Desktop Only) */}
      <aside className="hidden md:flex w-64 bg-white border-r border-neutral-200/50 flex-col justify-between h-screen sticky top-0 shrink-0">
        <div className="p-6">
          <div className="flex items-center gap-3 mb-10 px-2">
            <div className="w-8 h-8 bg-neutral-900 rounded-lg flex items-center justify-center shadow-md">
              <span className="text-white text-sm font-bold">E</span>
            </div>
            <h1 className="text-lg font-bold text-neutral-900 tracking-tight">Ebinghausser</h1>
          </div>
          <nav className="space-y-1">
            {navItems.map(item => {
              const IconComp = item.icon;
              return (
                <button key={item.id} onClick={() => handleTabChange(item.id)} className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${activeTab === item.id ? "bg-neutral-900 text-white shadow-md font-semibold" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"}`}>
                  <IconComp />{item.label}
                </button>
              );
            })}
            <button onClick={() => handleTabChange("settings")} className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${activeTab === "settings" ? "bg-neutral-900 text-white shadow-md font-semibold" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"}`}>
               <Icons.Settings />設定
            </button>
            <button 
          onClick={() => {
            setProfileForm({
              nickname: appData.userProfile?.nickname || "ユーザー",
              avatarBase64: appData.userProfile?.avatarBase64 || ""
            });
            handleTabChange("profile");
          }} 
          className={`flex flex-col md:flex-row items-center gap-1 md:gap-3 px-3 py-1.5 md:py-2.5 rounded-xl w-full text-xs md:text-sm font-medium transition-colors ${activeTab === "profile" ? "bg-blue-600 text-white" : "text-neutral-500 hover:bg-neutral-100"}`}
        >
          <Icons.User /> <span>プロフィール</span>
        </button>
          </nav>
        </div>
        <div className="p-6">
          {user ? (
            <div className="flex items-center justify-between gap-3 bg-[#FDFBF7] p-3 rounded-xl border border-neutral-200/50 shadow-sm">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-8 h-8 shrink-0 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-700 font-bold text-sm">
                  {user.email?.charAt(0).toUpperCase() || "U"}
                </div>
                <div className="overflow-hidden">
                  <p className="text-xs font-semibold text-neutral-800 truncate">{user.email}</p>
                  <p className="text-[9px] text-emerald-600 font-semibold tracking-wider">同期オンライン</p>
                </div>
              </div>
              <button onClick={handleLogout} className="text-neutral-400 hover:text-red-500 transition shrink-0 p-1"><Icons.Trash /></button>
            </div>
          ) : (
            <div className="space-y-2 bg-[#FDFBF7] p-4 rounded-xl border border-neutral-200/50 shadow-sm">
              <p className="text-[10px] text-neutral-500 font-medium text-center">ゲストモード（ローカル）</p>
              <button onClick={() => setIsAuthModalOpen(true)} className="w-full bg-neutral-900 text-white py-2.5 rounded-lg text-xs font-semibold hover:bg-neutral-800 transition">
                ログイン / 登録
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* BOTTOM NAVIGATION (Mobile Only) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-neutral-200 flex items-center justify-around px-1 py-2 z-40 pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.05)] overflow-x-auto hide-scrollbar gap-1">
         {navItems.map(item => {
           const MobileIcon = item.icon;
           return (
           <button key={item.id} onClick={() => handleTabChange(item.id)} className={`flex flex-col items-center justify-center gap-1 p-2 min-w-[60px] rounded-xl transition ${activeTab === item.id ? 'text-neutral-900 bg-neutral-50' : 'text-neutral-400 hover:bg-neutral-50'}`}>
             <MobileIcon />
             <span className="text-[9px] font-medium leading-none mt-0.5">{item.label.slice(0, 4)}</span>
           </button>
         )})}
         
         <button onClick={() => user ? handleTabChange('settings') : setIsAuthModalOpen(true)} className={`flex flex-col items-center justify-center gap-1 p-2 min-w-[60px] rounded-xl transition ${activeTab === 'settings' ? 'text-emerald-600 bg-emerald-50' : 'text-neutral-400 hover:bg-neutral-50'}`}>
           {user ? (
             <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shadow-sm">
               {user.email?.charAt(0).toUpperCase() || "U"}
             </div>
           ) : (
             <Icons.User />
           )}
           <span className="text-[9px] font-medium leading-none mt-0.5">{user ? "設定" : "ログイン"}</span>
         </button>
      </nav>

      {/* MAIN CONTENT */}
      <main className="flex-1 md:h-screen overflow-y-auto flex flex-col">
        
        {/* HEADER */}
        <header className="px-6 md:px-10 py-6 shrink-0 bg-[#FDFBF7]/90 backdrop-blur-md z-10 sticky top-0 flex flex-col md:flex-row md:justify-between md:items-end border-b border-neutral-200/50 gap-4">
          <div>
            <p className="text-xs md:text-sm font-medium text-neutral-400 mb-1">{dateObj.getMonth() + 1}月{dateObj.getDate()}日 ({dayOfWeekStr})</p>
            <h2 className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight">
               {activeTab === 'home' && 'Overview'}
               {activeTab === 'plans' && '学習計画管理'}
               {activeTab === 'assignments' && '課題・提出物'}
               {activeTab === 'timetable' && '標準時間割'}
               {activeTab === 'calendar' && 'カレンダー'}
               {activeTab === 'social' && 'ソーシャル（仲間）'}
               {activeTab === 'settings' && '設定'}
            </h2>
          </div>
          <div className="flex gap-2 w-full md:w-auto">
             <button onClick={() => setIsAssignmentModalOpen(true)} className="flex-1 md:flex-none bg-white border border-neutral-200 text-neutral-900 text-xs md:text-sm font-medium px-4 py-2.5 rounded-xl shadow-sm hover:bg-neutral-50 transition">
               ＋ 課題
             </button>
             <button onClick={() => setIsTaskModalOpen(true)} className="flex-1 md:flex-none bg-neutral-900 text-white text-xs md:text-sm font-medium px-4 py-2.5 rounded-xl shadow-sm hover:bg-neutral-800 transition">
               ＋ タスク追加
             </button>
          </div>
        </header>

        <div key={activeTab} className="flex-1 fade-in-up">
        
        {activeTab === "home" && (
          <div className="p-6 md:p-10 flex flex-col xl:flex-row gap-8">
            
            {/* LEFT COLUMN: Tasks & Timetable */}
            <div className="w-full xl:w-[360px] shrink-0 space-y-6">
              
              {/* --- ブラウザネイティブ通知（バックグラウンド通知）の許可要求 UI --- */}
              {notificationPermission === "default" && (
                <div className="bg-neutral-900 text-white p-4 rounded-3xl flex justify-between items-center shadow-lg border border-neutral-800">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                      <Icons.Bell />
                    </div>
                    <span className="text-[11px] font-medium leading-tight">時間割や課題の通知を<br/>バックグラウンドで受け取る</span>
                  </div>
                  <button onClick={requestNotificationPermission} className="text-[10px] font-bold bg-white text-neutral-900 px-3 py-2 rounded-xl hover:bg-neutral-200 transition shrink-0 shadow-sm">
                    許可する
                  </button>
                </div>
              )}

              {/* Notifications */}
              {notifications.length > 0 && (
                <div className="space-y-2">
                  {notifications.map((n, i) => (
                    <div key={i} className={`flex items-start gap-2 p-3 rounded-xl text-xs font-medium border ${n.type === 'danger' ? 'bg-red-50 border-red-200 text-red-700' : n.type === 'warning' ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-blue-50 border-blue-200 text-blue-700'}`}>
                      <div className="mt-0.5"><Icons.Warning /></div>
                      <span className="leading-relaxed">{String(n.message)}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Today's Quota */}
              <div className="bg-white p-6 rounded-3xl border border-neutral-200/50 shadow-sm">
                <div className="flex justify-between items-end mb-4">
                  <h3 className="text-sm font-semibold text-neutral-500">今日のノルマ達成率</h3>
                  <p className="text-2xl font-semibold text-neutral-900">{completedTasks.length} <span className="text-sm text-neutral-400 font-medium">/ {displayTodaysTasks.length}</span></p>
                </div>
                <div className="w-full bg-neutral-100 h-3 rounded-full overflow-hidden">
                  <div className="bg-emerald-500 h-full transition-all duration-700 ease-out" style={{ width: `${progressPercentage}%` }}></div>
                </div>
              </div>

              {/* Task List */}
              <div className="bg-white p-6 rounded-3xl border border-neutral-200/50 shadow-sm flex flex-col min-h-[400px]">
                <div className="flex justify-between items-center mb-4 shrink-0">
                  <h3 className="text-sm font-semibold text-neutral-900">AI おすすめ</h3>
                  <span className="text-[10px] font-medium bg-neutral-100 text-neutral-500 px-2 py-1 rounded-lg">計 {estimatedTime} 分</span>
                </div>
                
                <div className="space-y-3 overflow-y-auto pr-2 flex-1">
                  {displayTodaysTasks.length === 0 && <p className="text-xs font-medium text-neutral-400 text-center py-10">今日のタスクはありません</p>}
                  {displayTodaysTasks.map((t) => (
                    <div key={t.id} className={`p-3.5 rounded-2xl border ${t.completed ? 'border-neutral-100 bg-neutral-50/50 opacity-60' : 'border-neutral-200/80 bg-white shadow-sm'} relative group flex gap-3 transition-all`}>
                      <button onClick={() => toggleTask(t)} className={`mt-0.5 shrink-0 w-5 h-5 rounded-md flex items-center justify-center border-2 transition-colors ${t.completed ? 'bg-neutral-900 border-neutral-900 text-white' : 'border-neutral-300 hover:border-neutral-900'}`}>
                        {t.completed && <Icons.Check />}
                      </button>
                      
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                           <span className="text-[9px] font-medium text-white px-1.5 py-0.5 rounded" style={{ backgroundColor: SUBJECT_COLORS[String(t.subject)] || SUBJECT_COLORS["その他"] }}>{String(t.subject)}</span>
                           {t.isReview && <span className="bg-blue-100 text-blue-700 text-[9px] px-1.5 py-0.5 rounded font-medium">エビングハウス復習</span>}
                           {t.isPlanQuota && <span className="bg-amber-100 text-amber-700 text-[9px] px-1.5 py-0.5 rounded font-medium">計画ノルマ</span>}
                        </div>
                        <p className={`text-sm font-semibold leading-tight ${t.completed ? 'text-neutral-400 line-through' : 'text-neutral-800'}`}>{String(t.title)}</p>
                        <div className="flex items-center justify-between mt-2">
                           <div className="flex items-center gap-2">
                             <span className="text-[10px] text-neutral-500 font-medium bg-neutral-100 px-1.5 py-0.5 rounded"><Icons.Target />{t.volume}{String(t.unit)}</span>
                             <span className="text-[10px] text-neutral-400 font-medium"><Icons.Clock />{t.duration}分</span>
                           </div>
                           {!t.completed && (
                             <button onClick={() => startFocusWithTask(t)} className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded hover:bg-emerald-100 flex items-center gap-1">
                               <Icons.Play />Focus
                             </button>
                           )}
                        </div>
                      </div>
                      {!t.isPlanQuota && <button onClick={() => deleteTask(t.id)} className="opacity-0 md:group-hover:opacity-100 opacity-100 text-neutral-300 hover:text-red-500 transition absolute right-3 top-3"><Icons.Trash /></button>}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Dashboard */}
            <div className="flex-1 space-y-6">
              
              {/* Up Next Card */}
              <div className="bg-gradient-to-br from-neutral-900 to-neutral-800 rounded-3xl p-6 md:p-8 shadow-xl text-white relative overflow-hidden flex flex-col justify-between min-h-[220px]">
                <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/20 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none"></div>
                
                <div className="relative z-10">
                  <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold mb-4 tracking-wider">
                    <span>NEXT UP</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  </div>
                  {nextTask ? (
                    <>
                      <p className="text-xs md:text-sm text-neutral-300 font-medium mb-1">{String(nextTask.subject)}</p>
                      <h3 className="text-2xl md:text-3xl font-semibold mb-5 tracking-tight line-clamp-2">{String(nextTask.title)}</h3>
                      <div className="flex gap-2 md:gap-3 text-xs md:text-sm text-neutral-200 font-medium">
                        <span className="bg-white/10 px-3 py-1.5 rounded-lg backdrop-blur-md"><Icons.Clock />{nextTask.duration}分</span>
                        <span className="bg-white/10 px-3 py-1.5 rounded-lg backdrop-blur-md"><Icons.Target />{nextTask.volume}{String(nextTask.unit)}</span>
                      </div>
                    </>
                  ) : (
                    <h3 className="text-xl md:text-2xl font-semibold mt-4 text-neutral-200">今日のタスクはすべて完了しました。</h3>
                  )}
                </div>

                {nextTask && (
                  <div className="md:absolute right-8 top-1/2 md:-translate-y-1/2 flex flex-row md:flex-col gap-3 w-full md:w-48 z-10 mt-6 md:mt-0">
                    <button onClick={() => toggleTask(nextTask)} className="flex-1 md:flex-none bg-white text-neutral-900 text-xs md:text-sm font-semibold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 hover:bg-neutral-100 transition shadow-lg md:hover:scale-105 active:scale-95">
                      <Icons.Play /> 完了にする
                    </button>
                    <button onClick={() => startFocusWithTask(nextTask)} className="flex-1 md:flex-none bg-emerald-500 text-white text-xs md:text-sm font-semibold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 hover:bg-emerald-600 transition shadow-lg md:hover:scale-105">
                      <Icons.Focus /> 集中モード
                    </button>
                  </div>
                )}
              </div>

              {/* Stats & Charts Row */}
              <div className="flex flex-col md:flex-row gap-6">
                
                {/* 総合学習時間 & 今日の時間 */}
                <div className="bg-white p-6 rounded-3xl border border-neutral-200/50 shadow-sm w-full md:w-1/3 flex flex-col justify-between">
                   <div>
                     <h3 className="text-sm font-semibold text-neutral-900 mb-6">総合学習時間</h3>
                     <div className="flex items-baseline gap-1 mb-6">
                        <span className="text-4xl md:text-5xl font-bold text-emerald-600">{totalAllLearningHours}</span>
                        <span className="text-sm font-medium text-neutral-500">時間</span>
                     </div>
                   </div>
                   <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                     <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">本日の学習</p>
                     <p className="text-xl font-bold text-neutral-900">{totalLearningMinutes} <span className="text-xs font-medium text-neutral-500">分</span></p>
                   </div>
                </div>

                {/* Retention Rate & Data */}
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-6 rounded-3xl border border-blue-100 flex flex-col justify-center relative overflow-hidden">
                    <div className="absolute -right-4 -bottom-4 text-blue-500/10"><svg className="w-32 h-32" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
                    <p className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-2 relative z-10">推定記憶定着率</p>
                    <div className="flex items-baseline gap-1 relative z-10">
                      <span className="text-4xl md:text-5xl font-semibold text-blue-900">{retentionRate}</span>
                      <span className="text-lg font-medium text-blue-700">%</span>
                    </div>
                    <p className="text-[9px] md:text-[10px] text-blue-500 font-medium mt-2 relative z-10 leading-relaxed">
                      ※ エビングハウスの忘却曲線 <br className="hidden md:block"/>(R = e^(-t/S)) より算出
                    </p>
                  </div>

                  {/* Subject Balance (Pie Chart) */}
                  <div className="bg-white p-6 rounded-3xl border border-neutral-200/50 shadow-sm flex flex-col items-center justify-center">
                     <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider mb-2 self-start">科目バランス</p>
                     <div className="relative w-24 h-24 mb-2">
                       <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                         <circle cx="50" cy="50" r="40" fill="transparent" stroke="#f1f5f9" strokeWidth="20" />
                         {totalCompletedTime > 0 && Object.entries(subjectTimeMap).map(([subj, time]) => {
                           const percentage = (time / totalCompletedTime) * 100;
                           const strokeDasharray = `${percentage * 2.51} 251.2`;
                           const offset = chartOffsetAcc;
                           chartOffsetAcc += percentage * 2.51;
                           return (
                             <circle key={subj} cx="50" cy="50" r="40" fill="transparent" stroke={SUBJECT_COLORS[String(subj)] || "#94a3b8"} strokeWidth="20" strokeDasharray={strokeDasharray} strokeDashoffset={-offset} className="transition-all duration-1000" />
                           );
                         })}
                       </svg>
                       <div className="absolute inset-0 flex flex-col items-center justify-center bg-white rounded-full m-3">
                         <span className="text-sm font-bold text-neutral-900">{totalCompletedTime}</span>
                       </div>
                     </div>
                     <div className="flex flex-wrap justify-center gap-1.5">
                       {Object.entries(subjectTimeMap).map(([subj, _]) => (
                          <div key={subj} className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: SUBJECT_COLORS[String(subj)] }}></span>
                            <span className="text-[9px] font-medium text-neutral-600">{String(subj)}</span>
                          </div>
                       ))}
                     </div>
                  </div>
                </div>

              </div>

              {/* Plans Preview */}
              <div className="bg-white p-6 rounded-3xl border border-neutral-200/50 shadow-sm">
                <div className="flex justify-between items-center mb-5">
                  <h3 className="text-sm font-semibold text-neutral-900">進行中の学習計画</h3>
                  <button onClick={() => handleTabChange("plans")} className="text-xs font-medium text-emerald-600 hover:text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg">管理画面へ</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(appData.plans || []).length === 0 ? (
                    <p className="text-xs font-medium text-neutral-400 col-span-2 py-4">登録されている長期計画はありません。</p>
                  ) : (
                    appData.plans.slice(0,2).map((p) => (
                      <div key={p.id} className="border border-neutral-100 rounded-2xl p-4 flex gap-4 bg-[#FDFBF7]">
                        {p.imageBase64 ? (
                           <img src={p.imageBase64} className="w-10 h-10 md:w-12 md:h-12 rounded-xl object-cover shadow-sm border border-neutral-200" alt="plan" />
                        ) : (
                           <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-white border border-neutral-200 shadow-sm flex items-center justify-center text-neutral-400">
                              <Icons.Plan />
                           </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="text-xs md:text-sm font-semibold text-neutral-900 mb-2 truncate">{String(p.name)}</h4>
                          <div className="w-full bg-neutral-200 h-1.5 rounded-full mb-1.5 overflow-hidden">
                             <div className="bg-emerald-500 h-full transition-all" style={{ width: `${Math.min(100, (p.progress / p.totalVolume)*100)}%` }}></div>
                          </div>
                          <div className="flex justify-between text-[9px] md:text-[10px] text-neutral-500 font-medium">
                            <span>{p.progress} / {p.totalVolume} {String(p.unit)}</span>
                            <span>{Math.round((p.progress / p.totalVolume)*100)}%</span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>
          </div>
        )}
{/* -------------------------------------------------------------
            TAB: PROFILE (ニックネーム・アイコン設定画面)
           ------------------------------------------------------------- */}
        {activeTab === "profile" && (
          <div className="max-w-xl mx-auto space-y-6">
            <div>
              <h3 className="text-xl font-bold text-slate-800">プロフィール設定</h3>
              <p className="text-xs text-slate-500">アイコンやニックネームはソーシャル機能で他のユーザーに表示されます。</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-sm">
              <form onSubmit={handleSaveProfile} className="space-y-6">
                <div className="flex flex-col items-center gap-4">
                  <div className="relative group">
                    {/* アイコン画像表示部分（切り抜き対応） */}
                    <div className="w-32 h-32 rounded-full overflow-hidden bg-slate-100 border-4 border-slate-200 flex items-center justify-center shadow-inner">
                      {profileForm.avatarBase64 ? (
                        <img src={profileForm.avatarBase64} alt="Avatar Preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="text-slate-400">
                          <Icons.User />
                        </div>
                      )}
                    </div>
                    {/* 画像アップロードボタン（ホバーで表示） */}
                    <label className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity rounded-full cursor-pointer text-white">
                      <Icons.Plan />
                      <span className="text-xs font-bold mt-1">画像を選択</span>
                      <input 
                        type="file" 
                        accept="image/*" 
                        className="hidden" 
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              setProfileForm({ ...profileForm, avatarBase64: ev.target?.result as string });
                            };
                            reader.readAsDataURL(file);
                          }
                        }} 
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-slate-400">画像をタップするとフォルダから写真を選択できます。</p>
                </div>

                {/* ニックネーム入力部分 */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ニックネーム</label>
                  <input 
                    type="text" 
                    placeholder="表示名を入力" 
                    value={profileForm.nickname} 
                    onChange={(e) => setProfileForm({ ...profileForm, nickname: e.target.value })} 
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition-all" 
                    required 
                  />
                </div>

                <button type="submit" className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-md hover:shadow-lg transition-all text-sm">
                  プロフィールを保存
                </button>
              </form>
            </div>
          </div>
        )}
        {/* TAB 3: PLANS */}
        {activeTab === "plans" && (
          <div className="p-6 md:p-10">
             <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {(appData.plans || []).length === 0 && <p className="text-sm text-neutral-400 col-span-2 text-center py-10">計画がありません。</p>}
                {(appData.plans || []).map(p => (
                  <div key={p.id} className="bg-white border border-neutral-200/60 rounded-3xl p-6 relative group shadow-sm flex flex-col gap-4 hover:border-neutral-300 transition">
                    <div className="absolute top-4 right-4 flex gap-2">
                      <button onClick={() => openPlanModal(p)} className="text-neutral-300 hover:text-blue-500 md:opacity-0 md:group-hover:opacity-100 transition p-1"><Icons.Edit /></button>
                      <button onClick={() => deletePlan(p.id)} className="text-neutral-300 hover:text-red-500 md:opacity-0 md:group-hover:opacity-100 transition p-1"><Icons.Trash /></button>
                    </div>
                    
                    <div className="flex gap-4 items-center mt-2">
                      {p.imageBase64 ? (
                         <img src={p.imageBase64} className="w-14 h-14 md:w-16 md:h-16 rounded-xl object-cover shadow-sm border border-neutral-200" alt="plan" />
                      ) : (
                         <div className="w-14 h-14 md:w-16 md:h-16 rounded-xl bg-neutral-50 border border-neutral-200 shadow-sm flex items-center justify-center text-neutral-400">
                            <Icons.Plan />
                         </div>
                      )}
                      <div>
                        <h4 className="font-semibold text-base md:text-lg text-neutral-900 leading-tight pr-12">{String(p.name)}</h4>
                        <p className="text-[10px] md:text-xs text-neutral-500 font-medium mt-1">{String(p.startDate)} 〜 {String(p.endDate)}</p>
                      </div>
                    </div>

                    <div className="bg-[#FDFBF7] p-4 rounded-2xl border border-neutral-100 flex justify-between items-center mt-2">
                       <div>
                         <p className="text-[9px] md:text-[10px] font-medium text-neutral-400 mb-0.5">自動ペース配分</p>
                         <p className="text-sm md:text-base font-semibold text-neutral-900">{p.dailyQuota} <span className="text-[10px] md:text-xs font-medium text-neutral-500">{String(p.unit)} / 日</span></p>
                       </div>
                       <div className="text-right">
                         <p className="text-[9px] md:text-[10px] font-medium text-neutral-400 mb-0.5">現在の進捗</p>
                         <p className="text-sm md:text-base font-semibold text-emerald-600">{p.progress} <span className="text-[10px] md:text-xs font-medium text-neutral-500">/ {p.totalVolume} {String(p.unit)}</span></p>
                       </div>
                    </div>
                  </div>
                ))}
             </div>
          </div>
        )}

        {/* TAB 4: ASSIGNMENTS (個人 + 共有課題を統合して表示) */}
        {activeTab === "assignments" && (
          <div className="p-6 md:p-10">
             <div className="bg-white border border-neutral-200/60 rounded-3xl divide-y overflow-hidden shadow-sm">
                {displayAssignments.length === 0 && <p className="p-10 text-sm text-neutral-400 text-center">登録された課題はありません。</p>}
                {displayAssignments.map(a => {
                  const isUrgent = Math.ceil((new Date(a.dueDate).getTime() - new Date(todayStr).getTime()) / (1000 * 3600 * 24)) <= 1 && !a.completed;
                  return (
                    <div key={a.id} className={`p-4 md:p-5 flex justify-between items-center hover:bg-neutral-50 transition ${a.completed ? 'opacity-50' : ''}`}>
                      <div className="flex items-center gap-3 md:gap-4 flex-1 min-w-0 pr-2">
                        <button onClick={() => toggleAssignment(a)} className={`shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-colors ${a.completed ? 'bg-neutral-900 border-neutral-900 text-white' : 'border-neutral-300'}`}>
                           {a.completed && <Icons.Check />}
                        </button>
                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                           <span className="hidden md:inline-block text-[10px] text-white px-2 py-0.5 rounded font-medium" style={{ backgroundColor: SUBJECT_COLORS[String(a.subject)] || SUBJECT_COLORS["その他"] }}>{String(a.subject)}</span>
                           {a.isShared && <span className="bg-emerald-100 text-emerald-800 text-[9px] px-1.5 py-0.5 rounded font-bold">共有課題</span>}
                        </div>
                        <span className={`text-xs md:text-sm font-semibold truncate ${a.completed ? 'line-through text-neutral-400' : 'text-neutral-800'}`}>
                          {String(a.title)} {a.roomName && <span className="text-[10px] text-neutral-400 font-normal ml-1">from {a.roomName}</span>}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 md:gap-4 shrink-0">
                        <span className={`text-[10px] md:text-xs font-medium px-2 py-1 rounded-lg ${isUrgent ? 'bg-red-50 text-red-600 border border-red-100' : 'bg-neutral-100 text-neutral-500'}`}>期限: {String(a.dueDate)}</span>
                        <button onClick={() => deleteAssignment(a)} className="p-2 text-neutral-300 hover:text-red-500"><Icons.Trash /></button>
                      </div>
                    </div>
                  )
                })}
             </div>
          </div>
        )}

        {/* TAB 5: TIMETABLE */}
        {activeTab === "timetable" && (
          <div className="p-6 md:p-10">
             <header className="mb-8">
               <div className="flex bg-white border border-neutral-200/60 p-1.5 rounded-2xl w-full max-w-lg shadow-sm overflow-x-auto">
                 {WEEKDAYS_ONLY.map(day => (
                   <button key={day} onClick={() => setActiveDay(day)} className={`flex-1 min-w-[50px] py-2 text-xs md:text-sm font-medium rounded-xl transition ${activeDay === day ? 'bg-neutral-900 text-white shadow-sm' : 'text-neutral-500 hover:bg-neutral-50'}`}>{day.slice(0,3)}</button>
                 ))}
               </div>
             </header>
             <div className="bg-white border border-neutral-200/60 rounded-3xl overflow-hidden shadow-sm overflow-x-auto">
               <div className="min-w-[600px]">
                 <div className="p-4 bg-[#FDFBF7] border-b border-neutral-200 flex text-xs font-medium text-neutral-500 uppercase">
                   <span className="w-12 md:w-16 text-center">時限</span>
                   <span className="w-28 md:w-32">時間帯</span>
                   <span className="w-40 md:w-48">科目選択</span>
                   <span className="flex-1">学習タイプ（予習復習通知と連動）</span>
                 </div>
                 <div className="divide-y divide-neutral-100">
                   {(appData.timetable[activeDay] || []).map((item, index) => (
                     <div key={item.period} className="p-4 flex items-center gap-4 md:gap-6 hover:bg-neutral-50/50 transition">
                       <span className="w-12 md:w-16 text-sm font-semibold text-neutral-900 text-center">{String(item.period)}限</span>
                       <span className="w-28 md:w-32 text-[10px] md:text-xs font-mono font-medium text-neutral-400">{String(item.time)}</span>
                       <select value={item.subject} onChange={(e) => updateTimetable(activeDay, index, "subject", e.target.value)} className="w-40 md:w-48 bg-white border border-neutral-200 rounded-xl text-xs md:text-sm font-semibold px-3 py-2 outline-none focus:border-neutral-900">
                         <option value="">-- 未設定 --</option>
                         {SUBJECT_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                       </select>
                       <div className="flex gap-1.5 md:gap-2 flex-1 flex-wrap">
                         {TASK_TYPE_OPTIONS.map(type => {
                           const isSelected = (item.taskTypes || []).includes(type);
                           return (
                             <button key={type} onClick={() => toggleTimetableTaskType(activeDay, index, type)} className={`text-[10px] md:text-[11px] font-medium px-3 py-1.5 rounded-lg border-2 transition ${isSelected ? 'bg-neutral-900 border-neutral-900 text-white shadow-sm' : 'bg-white border-neutral-200 text-neutral-400 hover:border-neutral-400'}`}>
                               {type}
                             </button>
                           )
                         })}
                       </div>
                     </div>
                   ))}
                 </div>
               </div>
             </div>
          </div>
        )}

        {/* TAB 6: CALENDAR */}
        {activeTab === "calendar" && (
          <div className="p-6 md:p-10">
             <header className="flex flex-col md:flex-row md:justify-between md:items-center mb-8 gap-4">
               <form onSubmit={addCalendarEvent} className="flex gap-2 bg-white p-2 rounded-2xl border border-neutral-200/60 shadow-sm w-full md:w-auto">
                 <input type="date" required value={calendarEventForm.date} onChange={e=>setCalendarEventForm({...calendarEventForm, date: e.target.value})} className="bg-transparent px-2 py-1.5 text-xs md:text-sm font-medium outline-none text-neutral-600" />
                 <input type="text" required placeholder="予定を追加" value={calendarEventForm.title} onChange={e=>setCalendarEventForm({...calendarEventForm, title: e.target.value})} className="bg-transparent border-l border-neutral-200 px-3 py-1.5 text-xs md:text-sm font-medium outline-none flex-1 md:w-48" />
                 <button type="submit" className="bg-neutral-900 text-white px-4 py-1.5 rounded-xl text-xs font-medium shrink-0">追加</button>
               </form>
             </header>

             <div className="bg-white border border-neutral-200/60 rounded-3xl shadow-sm overflow-hidden overflow-x-auto">
               <div className="min-w-[600px]">
                 <div className="grid grid-cols-7 border-b border-neutral-200 bg-[#FDFBF7]">
                   {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => <div key={d} className="p-3 text-center text-[10px] font-medium text-neutral-400 uppercase tracking-wider">{d}</div>)}
                 </div>
                 <div className="grid grid-cols-7 auto-rows-[100px] md:auto-rows-[120px] divide-x divide-y divide-neutral-100 border-l border-t border-neutral-100">
                   {calendarDays.map((dateStr, i) => {
                     if (!dateStr) return <div key={`empty-${i}`} className="bg-neutral-50/50" />;
                     const dayEvents = allCalendarEvents.filter(e => e.date === dateStr);
                     const isToday = dateStr === todayStr;
                     return (
                       <div key={dateStr} className={`p-1.5 md:p-2 overflow-y-auto ${isToday ? "bg-emerald-50/30" : "bg-white"}`}>
                         <div className={`text-[10px] md:text-xs font-mono font-semibold mb-1.5 w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full ${isToday ? "bg-neutral-900 text-white" : "text-neutral-400"}`}>
                           {parseInt(dateStr.split("-")[2])}
                         </div>
                         <div className="space-y-1">
                           {dayEvents.map(e => (
                             <div key={e.id} className="group relative flex items-center justify-between">
                               <div className={`text-[8px] md:text-[9px] font-medium px-1.5 py-1 rounded truncate w-full ${e.type === 'goal' ? 'bg-blue-100 text-blue-700' : e.type === 'assignment' ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-700'}`}>
                                 {String(e.title)}
                               </div>
                               {e.type === 'event' && (
                                 <button onClick={() => deleteCalendarEvent(e.id)} className="absolute right-0 opacity-0 md:group-hover:opacity-100 bg-white/90 rounded text-red-500 p-0.5"><Icons.Trash /></button>
                               )}
                             </div>
                           ))}
                         </div>
                       </div>
                     );
                   })}
                 </div>
               </div>
             </div>
          </div>
        )}

        {/* --- SOCIAL TAB (LINE-like Chat with Approval System) --- */}
        {activeTab === "social" && (
          <div className="p-4 md:p-8 h-full flex flex-col">
             {socialState.waitingForApproval ? (
               <div className="flex-1 flex items-center justify-center">
                 <div className="bg-white p-8 rounded-3xl border border-neutral-200/50 shadow-sm w-full max-w-sm text-center">
                   <div className="w-16 h-16 border-4 border-emerald-100 border-t-emerald-500 rounded-full animate-spin mx-auto mb-6"></div>
                   <h3 className="font-bold text-lg text-neutral-900 mb-2">管理人の承認待ちです</h3>
                   <p className="text-xs text-neutral-500 leading-relaxed mb-6">
                     入室リクエストを送信しました。<br/>部屋の作成者が承認するまで少々お待ちください。
                   </p>
                   <button onClick={() => setSocialState(p=>({...p, waitingForApproval: false}))} className="text-xs font-bold text-neutral-400 hover:text-neutral-600">
                     キャンセルして戻る
                   </button>
                 </div>
               </div>
             ) : !socialState.activeRoom ? (
               <div className="flex-1 flex items-center justify-center">
                 <div className="bg-white p-8 rounded-3xl border border-neutral-200/50 shadow-sm w-full max-w-2xl flex flex-col md:flex-row gap-8">
                   {/* 部屋に参加 */}
                   <div className="flex-1 space-y-4">
                     <h3 className="font-bold text-lg text-neutral-900">勉強部屋に参加する</h3>
                     <form onSubmit={handleJoinRoom} className="space-y-3">
                       <input type="text" placeholder="部屋の名前" value={socialState.joinForm.name} onChange={e=>setSocialState(p=>({...p, joinForm: {...p.joinForm, name: e.target.value}}))} className="w-full bg-neutral-50 border border-neutral-200 px-4 py-3 rounded-xl text-sm outline-none focus:border-neutral-900" required />
                       <input type="password" placeholder="合言葉 (パスワード)" value={socialState.joinForm.pass} onChange={e=>setSocialState(p=>({...p, joinForm: {...p.joinForm, pass: e.target.value}}))} className="w-full bg-neutral-50 border border-neutral-200 px-4 py-3 rounded-xl text-sm outline-none focus:border-neutral-900" />
                       <button type="submit" className="w-full bg-neutral-900 text-white font-medium py-3 rounded-xl hover:bg-neutral-800 transition">入室リクエストを送る</button>
                     </form>
                   </div>
                   
                   <div className="hidden md:block w-px bg-neutral-100"></div>

                   {/* 部屋を作成 */}
                   <div className="flex-1 space-y-4">
                     <h3 className="font-bold text-lg text-neutral-900">新しく部屋を作る</h3>
                     <p className="text-[10px] text-neutral-500 font-medium leading-relaxed">
                       あなたが「管理人」となり、共有課題の作成や入室承認を行えるようになります。
                     </p>
                     <form onSubmit={handleCreateRoom} className="space-y-3">
                       <input type="text" required placeholder="新しい部屋の名前" value={socialState.createForm.name} onChange={e=>setSocialState(p=>({...p, createForm: {...p.createForm, name: e.target.value}}))} className="w-full bg-neutral-50 border border-neutral-200 px-4 py-3 rounded-xl text-sm outline-none focus:border-neutral-900" />
                       <input type="text" required placeholder="合言葉 (パスワード)" value={socialState.createForm.pass} onChange={e=>setSocialState(p=>({...p, createForm: {...p.createForm, pass: e.target.value}}))} className="w-full bg-neutral-50 border border-neutral-200 px-4 py-3 rounded-xl text-sm outline-none focus:border-neutral-900" />
                       <button type="submit" className="w-full bg-emerald-600 text-white font-medium py-3 rounded-xl hover:bg-emerald-700 transition shadow-sm">部屋を作成して入室</button>
                     </form>
                   </div>
                 </div>
               </div>
             ) : (
               /* チャット画面 (LINE風) & 管理画面 */
               <div className="flex-1 max-w-3xl w-full mx-auto flex flex-col h-full">
                 
                 {/* 管理人の承認UI */}
                 {socialState.activeRoom.adminId === currentUserId && socialState.activeRoom.pendingRequests.length > 0 && (
                   <div className="bg-emerald-50 p-4 rounded-3xl mb-4 border border-emerald-200 shadow-sm shrink-0">
                     <p className="text-xs font-bold text-emerald-800 mb-3 flex items-center gap-1"><Icons.Alert /> 入室リクエスト ({socialState.activeRoom.pendingRequests.length}件)</p>
                     <div className="space-y-2">
                       {socialState.activeRoom.pendingRequests.map(req => (
                         <div key={req.id} className="flex justify-between items-center text-sm bg-white p-2.5 rounded-xl border border-emerald-100 shadow-sm">
                           <span className="font-bold text-neutral-800">{req.userName}</span>
                           <div className="flex gap-2">
                             <button onClick={() => approveRequest(socialState.activeRoom!.id, req.id)} className="bg-neutral-900 text-white text-[10px] font-bold px-4 py-1.5 rounded-lg hover:bg-neutral-800 transition">承認</button>
                             <button onClick={() => rejectRequest(socialState.activeRoom!.id, req.id)} className="bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold px-3 py-1.5 rounded-lg hover:bg-red-100 transition">拒否</button>
                           </div>
                         </div>
                       ))}
                     </div>
                   </div>
                 )}

                 <div className="bg-white px-5 py-4 rounded-t-3xl border border-b-0 border-neutral-200/80 flex justify-between items-center shadow-sm z-10 relative shrink-0">
                   <div>
                     <h3 className="font-bold text-neutral-900 flex items-center gap-2">
                       {socialState.activeRoom.name}
                       {socialState.activeRoom.adminId === currentUserId && <span className="bg-amber-100 text-amber-800 text-[9px] px-1.5 py-0.5 rounded font-bold">管理人</span>}
                     </h3>
                     <p className="text-[10px] text-neutral-400 font-medium">メンバー: {socialState.activeRoom.members.length}人</p>
                   </div>
                   <div className="flex gap-2">
                     {/* 管理者のみ共有課題を作成できる */}
                     {socialState.activeRoom.adminId === currentUserId && (
                       <button onClick={() => setIsSharedAssignmentModalOpen(true)} className="text-xs font-bold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition border border-emerald-200 shadow-sm">
                         ＋ 共有課題
                       </button>
                     )}
                     <button onClick={() => setSocialState(p=>({...p, activeRoom: null}))} className="text-xs font-medium text-neutral-500 hover:text-red-500 flex items-center gap-1 bg-neutral-50 px-3 py-1.5 rounded-lg transition border border-neutral-200">
                       退出
                     </button>
                   </div>
                 </div>
                 
                 {/* チャットエリア */}
                 <div ref={chatScrollRef} className="flex-1 bg-[#8ba4c7] p-4 md:p-6 overflow-y-auto space-y-4 border-x border-neutral-200/80 shadow-inner">
                    {socialState.activeRoom.messages.length === 0 && (
                      <p className="text-center text-white/70 text-xs font-medium py-10 bg-black/10 rounded-xl max-w-xs mx-auto">メッセージはまだありません。<br/>挨拶してみましょう！</p>
                    )}
                    {socialState.activeRoom.messages.map(m => {
                      if (m.senderId === "system") {
                        return (
                          <div key={m.id} className="flex justify-center my-4">
                            <div className="balloon-system">
                              {m.text}
                            </div>
                          </div>
                        );
                      }
                      
                      const isMe = m.senderId === currentUserId;
                      return (
                        <div key={m.id} className={`flex ${isMe ? "justify-end" : "justify-start"} items-start gap-2`}>
                          {!isMe && (
                            <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center font-bold text-sm text-neutral-600 shrink-0 mt-2 shadow-sm">
                              {m.senderName.slice(0,1)}
                            </div>
                          )}
                          <div className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}>
                            {!isMe && <span className="text-[10px] text-white/90 ml-1 mb-0.5">{m.senderName}</span>}
                            <div className="flex items-end gap-1.5">
                              {isMe && <span className="text-[9px] text-white/80 mb-0.5 shrink-0">{m.time}</span>}
                              <div className={`relative max-w-[240px] md:max-w-md px-3.5 py-2.5 rounded-2xl text-[13px] md:text-sm shadow-sm leading-relaxed ${isMe ? "bg-[#85e249] text-neutral-900 rounded-tr-sm balloon-right" : "bg-white text-neutral-900 rounded-tl-sm balloon-left"}`}>
                                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                              </div>
                              {!isMe && <span className="text-[9px] text-white/80 mb-0.5 shrink-0">{m.time}</span>}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                 </div>

                 {/* メッセージ入力エリア */}
                 <div className="bg-white p-3 md:p-4 rounded-b-3xl border border-t-0 border-neutral-200/80 shadow-[0_-2px_10px_rgba(0,0,0,0.02)] shrink-0">
                   <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                     <input 
                       type="text" 
                       placeholder="メッセージを入力..." 
                       value={socialState.messageInput} 
                       onChange={e=>setSocialState(p=>({...p, messageInput: e.target.value}))} 
                       className="flex-1 bg-neutral-100 rounded-full px-5 py-3 outline-none text-sm focus:bg-neutral-200/50 transition" 
                     />
                     <button type="submit" disabled={!socialState.messageInput.trim()} className="bg-neutral-900 text-white w-11 h-11 rounded-full flex items-center justify-center shrink-0 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-neutral-800 transition shadow-sm">
                       <Icons.Send />
                     </button>
                   </form>
                 </div>
               </div>
             )}
          </div>
        )}

        {/* --- SETTINGS TAB --- */}
        {activeTab === "settings" && (
          <div className="flex-1 p-10 flex flex-col items-center justify-center animate-in fade-in">
             <div className="bg-white border border-red-200 rounded-3xl p-8 max-w-md w-full text-center shadow-sm">
                <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
                  <Icons.Alert />
                </div>
                <h2 className="text-xl font-semibold text-neutral-900 mb-2">設定・データ管理</h2>
                <p className="text-sm text-neutral-500 mb-8 leading-relaxed">
                  過去のバグデータが残っている場合や、アプリを完全に初期状態に戻したい場合は以下のボタンを押してください。
                </p>
                <button onClick={factoryResetData} className="w-full bg-red-600 hover:bg-red-700 text-white font-medium py-3.5 rounded-xl shadow-md transition">
                  データを完全に初期化する
                </button>
             </div>
          </div>
        )}

        </div>
      </main>

      {/* --- MODALS --- */}
      
      {/* 振り返りモーダル (Focus終了時) */}
      {isReflectionModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={saveReflectionTask} className="bg-white p-8 rounded-3xl w-full max-w-sm space-y-6 shadow-2xl relative">
            <div className="text-center">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Icons.Check />
              </div>
              <h3 className="text-xl font-semibold text-neutral-900">学習お疲れ様でした！</h3>
              <p className="text-[10px] text-neutral-500 font-medium mt-1 uppercase tracking-wider">{focusTargetTask?.title || "フリーフォーカス"}</p>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-neutral-500 mb-1 block">実際の学習時間 (分)</label>
                <input type="number" required min="0" value={reflectionInput.time} onChange={e => setReflectionInput({...reflectionInput, time: Number(e.target.value)})} className="w-full text-xl font-bold border border-neutral-200 p-3.5 rounded-xl outline-none focus:border-emerald-500 bg-neutral-50 text-center" />
              </div>
              {focusTargetTask && (
                <div>
                  <label className="text-[10px] font-bold text-neutral-500 mb-1 block">進捗度 ({focusTargetTask.unit})</label>
                  <input type="number" required min="0" value={reflectionInput.progress} onChange={e => setReflectionInput({...reflectionInput, progress: Number(e.target.value)})} className="w-full text-xl font-bold border border-neutral-200 p-3.5 rounded-xl outline-none focus:border-emerald-500 bg-neutral-50 text-center" />
                </div>
              )}
              <div>
                <label className="text-[10px] font-bold text-neutral-500 mb-1 block">振り返り・メモ（任意）</label>
                <textarea placeholder="難しかったところや次回の目標を記録..." value={reflectionInput.memo} onChange={e => setReflectionInput({...reflectionInput, memo: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3.5 rounded-xl outline-none focus:border-emerald-500 bg-neutral-50 h-24 resize-none"></textarea>
              </div>
            </div>
            
            <button type="submit" className="w-full bg-emerald-500 text-white text-sm font-bold py-4 rounded-xl shadow-md hover:bg-emerald-600 transition flex items-center justify-center gap-2">
              記録を保存して完了 <Icons.Check />
            </button>
          </form>
        </div>
      )}

      {/* 認証モーダル */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={handleAuthSubmit} className="bg-white p-8 rounded-3xl w-full max-w-sm space-y-6 shadow-2xl relative">
            <button type="button" onClick={() => setIsAuthModalOpen(false)} className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900">
               <Icons.Close />
            </button>
            <div className="text-center">
              <h3 className="text-xl font-semibold text-neutral-900">{authForm.isRegister ? 'アカウント登録' : 'ログイン'}</h3>
            </div>
            {authError && <div className="bg-red-50 text-red-600 text-xs font-medium p-3 rounded-xl border border-red-100">{authError}</div>}
            <div className="space-y-4">
              <input type="email" required placeholder="メールアドレス" value={authForm.email} onChange={e => setAuthForm({...authForm, email: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3.5 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" />
              <input type="password" required placeholder="パスワード (6文字以上)" value={authForm.password} onChange={e => setAuthForm({...authForm, password: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3.5 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" />
            </div>
            <button type="submit" className="w-full bg-neutral-900 text-white text-sm font-medium py-3.5 rounded-xl shadow-md hover:bg-neutral-800 transition">
              {authForm.isRegister ? '登録してクラウド保存を有効化' : 'ログイン'}
            </button>
            <div className="text-center pt-2">
              <button type="button" onClick={() => { setAuthForm({...authForm, isRegister: !authForm.isRegister}); setAuthError(""); }} className="text-xs font-medium text-emerald-600 hover:underline">
                {authForm.isRegister ? 'すでにアカウントをお持ちの方はこちら' : 'アカウントを新規作成する'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 学習計画モーダル */}
      {isPlanModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={savePlan} className="bg-white p-7 rounded-3xl w-full max-w-sm space-y-5 shadow-2xl relative">
            <button type="button" onClick={() => setIsPlanModalOpen(false)} className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900">
              <Icons.Close />
            </button>
            <h3 className="text-lg font-semibold text-neutral-900">{editingPlanId ? '学習計画の編集' : '学習計画を新規作成'}</h3>
            <div className="space-y-3">
              <input type="text" placeholder="計画名（例: 青チャート数ⅠA）" value={planForm.name} onChange={e => setPlanForm({...planForm, name: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" required />
              <div>
                <label className="text-[10px] font-medium text-neutral-500 mb-1 block">象徴となる画像（任意）</label>
                <div className="flex items-center gap-3">
                  {planForm.image && <img src={planForm.image} className="w-10 h-10 rounded-lg object-cover border border-neutral-200 shrink-0" alt="preview" />}
                  <input type="file" accept="image/*" onChange={handleImageUpload} className="w-full text-xs file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-medium file:bg-neutral-100 file:text-neutral-700 hover:file:bg-neutral-200" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="number" placeholder="目標総量" value={planForm.volume} onChange={e => setPlanForm({...planForm, volume: Number(e.target.value)})} className="text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" required />
                <select value={planForm.unit} onChange={e => setPlanForm({...planForm, unit: e.target.value})} className="text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" required>
                  <option value="ページ">ページ</option><option value="単語">単語</option><option value="章">章</option><option value="問">問</option><option value="回">回</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-medium text-neutral-500 mb-1 block">開始日</label>
                  <input type="date" value={planForm.start} onChange={e => setPlanForm({...planForm, start: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" required />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-neutral-500 mb-1 block">目標期限日</label>
                  <input type="date" value={planForm.end} onChange={e => setPlanForm({...planForm, end: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none focus:border-neutral-900 bg-neutral-50" required />
                </div>
              </div>
            </div>
            <button type="submit" className="w-full bg-neutral-900 text-white text-sm font-medium py-3.5 rounded-xl hover:bg-neutral-800 shadow-md transition">
              {editingPlanId ? '変更を保存する' : 'ペース配分を逆算して生成'}
            </button>
          </form>
        </div>
      )}

      {/* タスクモーダル */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={createTask} className="bg-white p-7 rounded-3xl w-full max-w-sm space-y-5 shadow-2xl relative">
            <button type="button" onClick={() => setIsTaskModalOpen(false)} className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900">
               <Icons.Close />
            </button>
            <h3 className="text-lg font-semibold text-neutral-900">新規タスクの追加</h3>
            <div className="space-y-3">
              <select value={taskForm.subject} onChange={e => setTaskForm({...taskForm, subject: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50" required>
                {SUBJECT_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              {(appData.plans || []).length > 0 && (
                <select value={taskForm.planId} onChange={e => setTaskForm({...taskForm, planId: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50">
                  <option value="">-- 学習計画と紐付けない --</option>
                  {(appData.plans || []).map(p => <option key={p.id} value={p.id}>{p.name} の進捗に反映する</option>)}
                </select>
              )}
              <input type="text" placeholder="タスク内容（例: 英単語 第3章）" value={taskForm.title} onChange={e => setTaskForm({...taskForm, title: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-[#FCFBF7]" required />
              <div className="grid grid-cols-2 gap-3">
                <div className="flex border border-neutral-200 rounded-xl overflow-hidden bg-neutral-50">
                  <input type="number" min="1" value={taskForm.volume} onChange={e => setTaskForm({...taskForm, volume: Number(e.target.value)})} className="w-full text-sm font-medium p-3 outline-none bg-transparent" required />
                  <select value={taskForm.unit} onChange={e => setTaskForm({...taskForm, unit: e.target.value})} className="text-sm font-medium p-3 outline-none bg-transparent border-l border-neutral-200" required>
                    <option value="ページ">P</option><option value="単語">語</option><option value="問">問</option><option value="回">回</option>
                  </select>
                </div>
                <div className="flex border border-neutral-200 rounded-xl overflow-hidden bg-neutral-50 pr-3 items-center">
                  <input type="number" min="1" value={taskForm.duration} onChange={e => setTaskForm({...taskForm, duration: Number(e.target.value)})} className="w-full text-sm font-medium p-3 outline-none bg-transparent" required />
                  <span className="text-xs font-medium text-neutral-400">分</span>
                </div>
              </div>
              <input type="date" value={taskForm.targetDate} onChange={e => setTaskForm({...taskForm, targetDate: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50" required />
            </div>
            <button type="submit" className="w-full bg-neutral-900 text-white text-sm font-medium py-3.5 rounded-xl shadow-md hover:bg-neutral-800 transition">
              タスクを追加
            </button>
          </form>
        </div>
      )}

      {/* 個人の課題登録モーダル */}
      {isAssignmentModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={createAssignment} className="bg-white p-7 rounded-3xl w-full max-w-sm space-y-5 shadow-2xl relative">
             <button type="button" onClick={() => setIsAssignmentModalOpen(false)} className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900">
               <Icons.Close />
             </button>
             <h3 className="text-lg font-semibold text-neutral-900">個人の提出課題を登録</h3>
             <div className="space-y-3">
               <select value={assignmentForm.subject} onChange={e => setAssignmentForm({...assignmentForm, subject: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50" required>
                 {SUBJECT_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
               </select>
               <input type="text" placeholder="課題名（例: 数学プリント）" value={assignmentForm.title} onChange={e => setAssignmentForm({...assignmentForm, title: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50" required />
               <div>
                 <label className="text-[10px] font-medium text-neutral-500 mb-1 block">提出締切日</label>
                 <input type="date" value={assignmentForm.dueDate} onChange={e => setAssignmentForm({...assignmentForm, dueDate: e.target.value})} className="w-full text-sm font-medium border border-neutral-200 p-3 rounded-xl outline-none bg-neutral-50" required />
               </div>
             </div>
             <button type="submit" className="w-full bg-red-600 hover:bg-red-700 text-white text-sm font-medium py-3.5 rounded-xl shadow-md transition">
               課題を登録する
             </button>
          </form>
        </div>
      )}

      {/* ソーシャル：管理者の共有課題作成モーダル */}
      {isSharedAssignmentModalOpen && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <form onSubmit={createSharedAssignment} className="bg-white p-7 rounded-3xl w-full max-w-sm space-y-5 shadow-2xl relative border-t-8 border-emerald-500">
             <button type="button" onClick={() => setIsSharedAssignmentModalOpen(false)} className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900">
               <Icons.Close />
             </button>
             <div>
               <h3 className="text-lg font-semibold text-neutral-900 flex items-center gap-2">
                  メンバー全員に共有課題を出す
               </h3>
               <p className="text-[10px] text-neutral-500 font-medium mt-1 leading-relaxed">
                  作成すると自動でチャットに通知され、メンバー全員の「課題・提出物」タブに反映されます。
               </p>
             </div>
             <div className="space-y-3">
               <select value={sharedAssignmentForm.subject} onChange={e => setSharedAssignmentForm({...sharedAssignmentForm, subject: e.target.value})} className="w-full text-sm font-medium border border-emerald-200 p-3 rounded-xl outline-none bg-emerald-50 focus:border-emerald-500" required>
                 {SUBJECT_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
               </select>
               <input type="text" placeholder="課題名（例: 数学 小テスト対策プリント）" value={sharedAssignmentForm.title} onChange={e => setSharedAssignmentForm({...sharedAssignmentForm, title: e.target.value})} className="w-full text-sm font-medium border border-emerald-200 p-3 rounded-xl outline-none bg-emerald-50 focus:border-emerald-500" required />
               <div>
                 <label className="text-[10px] font-medium text-neutral-500 mb-1 block">提出締切日</label>
                 <input type="date" value={sharedAssignmentForm.dueDate} onChange={e => setSharedAssignmentForm({...sharedAssignmentForm, dueDate: e.target.value})} className="w-full text-sm font-medium border border-emerald-200 p-3 rounded-xl outline-none bg-emerald-50 focus:border-emerald-500" required />
               </div>
             </div>
             <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium py-3.5 rounded-xl shadow-md transition">
               全員に課題を送信する
             </button>
          </form>
        </div>
      )}

    </div>
    </>
  );
}

function setChatImagePreview(arg0: null) {
  throw new Error("Function not implemented.");
}
