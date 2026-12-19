import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, ensureFirestoreOnline } from '../firebase';
import type {
  ImageQualityMetrics,
  LearningProgressRecord,
  ObjectAnalysisResult,
  SavedExploration,
} from '../types/insidex';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isOfflineOrUnavailableError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code.toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('network error') ||
    msg.includes('failed to fetch')
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function clampStr(val: string | undefined | null, max: number): string {
  return String(val || '').slice(0, max);
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: clampStr(user.email, 320),
        displayName: clampStr(user.displayName || 'INSIDEX Explorer', 120),
        photoURL: clampStr(user.photoURL, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: clampStr(user.email, 320),
        displayName: clampStr(user.displayName || 'INSIDEX Explorer', 120),
        photoURL: clampStr(user.photoURL, 1000),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      console.warn(`Firestore offline during profile sync (${userPath}); will sync next session.`);
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveExplorationToFirestore(params: {
  userId: string;
  analysis: ObjectAnalysisResult;
  imageQuality: ImageQualityMetrics;
  thumbnailDataUrl: string;
}): Promise<string> {
  const explorationId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${params.userId}/explorations/${explorationId}`;

  const docPayload = {
    id: explorationId,
    userId: params.userId,
    objectName: clampStr(params.analysis.objectName, 200) || 'Identified Object',
    objectCategory: clampStr(params.analysis.objectCategory, 120) || 'General',
    description: clampStr(params.analysis.description, 4000) || 'No description provided.',
    confidence: params.analysis.confidence,
    workingPrinciple: clampStr(params.analysis.workingPrinciple, 4000),
    thumbnailDataUrl: clampStr(params.thumbnailDataUrl, 145000),
    imageQuality: {
      width: Number(params.imageQuality.width) || 0,
      height: Number(params.imageQuality.height) || 0,
      blurScore: Number(params.imageQuality.blurScore) || 0,
      brightness: Number(params.imageQuality.brightness) || 0,
      contrast: Number(params.imageQuality.contrast) || 0,
      isBlurry: Boolean(params.imageQuality.isBlurry),
      qualityLabel: clampStr(params.imageQuality.qualityLabel, 40),
      summary: clampStr(params.imageQuality.summary, 400),
    },
    analysisData: {
      uncertaintyReason: clampStr(params.analysis.uncertaintyReason, 2000),
      needsClearerInput: Boolean(params.analysis.needsClearerInput),
      followUpPrompts: params.analysis.followUpPrompts
        .slice(0, 10)
        .map((s) => clampStr(s, 500)),
      materials: params.analysis.materials.slice(0, 20).map((s) => clampStr(s, 500)),
      realWorldApplications: params.analysis.realWorldApplications
        .slice(0, 15)
        .map((s) => clampStr(s, 500)),
      safetyClassification: {
        level: params.analysis.safetyClassification.level,
        warnings: params.analysis.safetyClassification.warnings
          .slice(0, 10)
          .map((s) => clampStr(s, 500)),
        educationalDisclaimer: clampStr(
          params.analysis.safetyClassification.educationalDisclaimer,
          1000,
        ),
      },
      components: params.analysis.components.slice(0, 25),
      disassemblySteps: params.analysis.disassemblySteps.slice(0, 20),
      assemblySteps: params.analysis.assemblySteps.slice(0, 20),
      explanations: {
        beginner: clampStr(params.analysis.explanations.beginner, 6000),
        intermediate: clampStr(params.analysis.explanations.intermediate, 6000),
        expert: clampStr(params.analysis.explanations.expert, 8000),
      },
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', params.userId, 'explorations', explorationId), docPayload);
    return explorationId;
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      throw new Error(
        'Cloud database is temporarily unreachable (offline). Check your internet connection and retry saving.',
      );
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listUserExplorations(userId: string): Promise<SavedExploration[]> {
  const path = `users/${userId}/explorations`;
  const runQuery = async () => {
    const q = query(
      collection(db, 'users', userId, 'explorations'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedExploration);
  };

  try {
    return await runQuery();
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      await ensureFirestoreOnline();
      await delay(800);
      try {
        return await runQuery();
      } catch (retryError) {
        if (isOfflineOrUnavailableError(retryError)) {
          throw new Error(
            'Cloud history is temporarily unreachable (offline). Check your connection and click Refresh.',
          );
        }
        handleFirestoreError(retryError, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteUserExploration(
  userId: string,
  explorationId: string,
): Promise<void> {
  const path = `users/${userId}/explorations/${explorationId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'explorations', explorationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function buildProgressId(objectName: string, imageHash?: string): string {
  const base = imageHash
    ? imageHash.slice(0, 16)
    : objectName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const clean = (base || 'object').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `prog_${clean}`;
}

export async function saveLearningProgressToFirestore(params: {
  userId: string;
  progressId: string;
  objectName: string;
  objectCategory: string;
  mode: 'assembly' | 'disassembly';
  currentStepIndex: number;
  completedAssemblySteps: number[];
  completedDisassemblySteps: number[];
  completedAssembly: boolean;
  completedDisassembly: boolean;
}): Promise<void> {
  const safeId = params.progressId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${params.userId}/learningProgress/${safeId}`;
  const docRef = doc(db, 'users', params.userId, 'learningProgress', safeId);

  const payload = {
    id: safeId,
    userId: params.userId,
    objectName: clampStr(params.objectName, 200) || 'Physical Object',
    objectCategory: clampStr(params.objectCategory, 120) || 'General',
    mode: params.mode === 'assembly' ? 'assembly' : 'disassembly',
    currentStepIndex: Math.max(0, Math.min(50, Math.round(params.currentStepIndex))),
    completedAssemblySteps: params.completedAssemblySteps
      .slice(0, 30)
      .map((n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)))),
    completedDisassemblySteps: params.completedDisassemblySteps
      .slice(0, 30)
      .map((n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)))),
    completedAssembly: Boolean(params.completedAssembly),
    completedDisassembly: Boolean(params.completedDisassembly),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(docRef, payload, { merge: false });
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      throw new Error(
        'Cloud database is temporarily unreachable (offline). Your progress remains saved locally on this device.',
      );
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getLearningProgressFromFirestore(
  userId: string,
  progressId: string,
): Promise<LearningProgressRecord | null> {
  const safeId = progressId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${userId}/learningProgress/${safeId}`;
  const docRef = doc(db, 'users', userId, 'learningProgress', safeId);

  const readOnce = async () => {
    const snap = await getDoc(docRef);
    return snap.exists() ? (snap.data() as LearningProgressRecord) : null;
  };

  try {
    return await readOnce();
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      await ensureFirestoreOnline();
      await delay(900);
      try {
        return await readOnce();
      } catch (retryError) {
        if (isOfflineOrUnavailableError(retryError)) {
          console.warn(
            `Firestore offline while reading learning progress (${path}); using local progress.`,
          );
          return null;
        }
        handleFirestoreError(retryError, OperationType.GET, path);
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

