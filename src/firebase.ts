import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  linkWithCredential,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updatePassword,
  signOut,
  onAuthStateChanged,
  Auth,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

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

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (typeof window !== 'undefined') {
  appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
}

export const app = appInstance as FirebaseApp;
export const auth = authInstance as Auth;
export const db = dbInstance as Firestore;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = authInstance?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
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

export function translateFirebaseAuthError(error: unknown): string {
  const errObj = error as { code?: string; message?: string } | null;
  const code = String(errObj?.code || '');
  const msg = String(errObj?.message || '');

  if (msg.startsWith('{') && msg.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(msg) as { error?: string; path?: string; authInfo?: { emailVerified?: boolean } };
      if (parsed.error?.toLowerCase().includes('permission') || parsed.error?.toLowerCase().includes('insufficient')) {
        if (parsed.authInfo?.emailVerified === false) {
          return 'Acesso negado na nuvem: seu e-mail ainda não foi verificado no Firebase. Confirme o link enviado ao seu e-mail ou entre com o botão Google.';
        }
        return `Permissão negada no banco em nuvem (${parsed.path || 'Firestore'}). Verifique se o e-mail usado é o Master autorizado e está verificado.`;
      }
      return `Erro ao sincronizar com a nuvem (${parsed.path || 'Firestore'}): ${parsed.error || 'verifique sua conexão'}.`;
    } catch {
      // segue para fallback padrão
    }
  }

  if (code === 'auth/operation-not-allowed') {
    return 'O login por E-mail/Senha ainda não está ativado no Firebase Authentication deste projeto. Ative-o no Firebase Console (Authentication → Sign-in method → E-mail/senha) ou use o botão "Entrar com Google".';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'E-mail ou senha incorretos na nuvem. Se você já usa esta conta com o Google, entre pelo botão "Entrar com Google" ou clique em "Definir/redefinir senha na nuvem".';
  }
  if (code === 'auth/user-not-found') {
    return 'Usuário ainda não cadastrado no Firebase Authentication com e-mail e senha.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Este e-mail já existe no Firebase Authentication com outro método ou senha.';
  }
  if (code === 'auth/weak-password') {
    return 'A senha precisa ter pelo menos 6 caracteres no Firebase Authentication.';
  }
  if (code === 'auth/invalid-email') {
    return 'O e-mail informado é inválido.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas em sequência. Aguarde alguns minutos ou entre usando o botão "Entrar com Google".';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Por segurança do Firebase, faça login novamente na nuvem antes de alterar esta senha.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login do Google. Libere os pop-ups para este site e tente novamente.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'A janela de login Google foi fechada antes de concluir a autenticação.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este domínio ainda não está autorizado no Firebase Authentication. Adicione este domínio em Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão com os servidores da nuvem. Verifique sua internet ou utilize o modo offline local.';
  }

  return msg || 'Não foi possível concluir a autenticação em nuvem.';
}

export async function testConnection(): Promise<boolean> {
  if (typeof window === 'undefined' || !dbInstance) return false;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor, verifique a configuração do Firebase.');
      return false;
    }
    // Se retornou permission-denied antes do login, a conexão de rede com o Firestore está ativa
    return true;
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export async function signInWithGoogle(): Promise<User> {
  if (!authInstance) {
    throw new Error('Autenticação em nuvem disponível apenas no navegador.');
  }
  const credential = await signInWithPopup(authInstance, googleProvider);
  return credential.user;
}

export async function signInWithEmailPasswordCloud(
  email: string,
  password: string
): Promise<User> {
  if (!authInstance) {
    throw new Error('Autenticação em nuvem disponível apenas no navegador.');
  }
  const credential = await signInWithEmailAndPassword(
    authInstance,
    email.trim().toLowerCase(),
    password
  );
  await credential.user.reload().catch(() => {});
  return authInstance.currentUser || credential.user;
}

export async function registerAndVerifyEmailPasswordCloud(
  email: string,
  password: string
): Promise<User> {
  if (!authInstance) {
    throw new Error('Autenticação em nuvem disponível apenas no navegador.');
  }
  const credential = await createUserWithEmailAndPassword(
    authInstance,
    email.trim().toLowerCase(),
    password
  );
  await sendEmailVerification(credential.user);
  return credential.user;
}

export async function resendCloudVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function sendCloudPasswordReset(email: string): Promise<void> {
  if (!authInstance) {
    throw new Error('Autenticação em nuvem disponível apenas no navegador.');
  }
  await sendPasswordResetEmail(authInstance, email.trim().toLowerCase());
}

export async function linkPasswordToCurrentCloudUser(
  email: string,
  password: string
): Promise<{ linked: boolean; alreadyLinked?: boolean; reason?: string }> {
  const user = authInstance?.currentUser;
  if (!user) {
    return { linked: false, reason: 'Sessão em nuvem não conectada.' };
  }
  const emailLimpo = (email || user.email || '').trim().toLowerCase();
  if (!emailLimpo || !password || password.length < 6) {
    return { linked: false, reason: 'E-mail ou senha inválidos para vínculo na nuvem.' };
  }
  const hasPasswordProvider = user.providerData?.some((p) => p.providerId === 'password');
  if (hasPasswordProvider) {
    return { linked: true, alreadyLinked: true };
  }
  try {
    const cred = EmailAuthProvider.credential(emailLimpo, password);
    await linkWithCredential(user, cred);
    return { linked: true };
  } catch (error: any) {
    const code = String(error?.code || '');
    if (code === 'auth/provider-already-linked' || code === 'auth/email-already-in-use') {
      return { linked: true, alreadyLinked: true };
    }
    return {
      linked: false,
      reason: translateFirebaseAuthError(error),
    };
  }
}

export async function updateCloudUserPassword(
  newPassword: string
): Promise<{ updated: boolean; reason?: string }> {
  const user = authInstance?.currentUser;
  if (!user) {
    return { updated: false, reason: 'Sessão em nuvem não conectada.' };
  }
  const hasPasswordProvider = user.providerData?.some((p) => p.providerId === 'password');
  if (!hasPasswordProvider && user.email) {
    const linkRes = await linkPasswordToCurrentCloudUser(user.email, newPassword);
    if (linkRes.linked && !linkRes.alreadyLinked) {
      return { updated: true };
    }
    if (!linkRes.linked) {
      return { updated: false, reason: linkRes.reason };
    }
  }
  try {
    await updatePassword(user, newPassword);
    return { updated: true };
  } catch (error: any) {
    return {
      updated: false,
      reason: translateFirebaseAuthError(error),
    };
  }
}

export async function logOutFirebase(): Promise<void> {
  if (!authInstance) return;
  await signOut(authInstance);
}

export function subscribeFirebaseAuth(
  callback: (user: User | null) => void
): () => void {
  if (!authInstance) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, callback);
}
