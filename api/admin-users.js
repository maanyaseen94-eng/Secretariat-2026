/* =========================================================
   دالة سيرفرلس (Vercel) لإدارة حسابات الدخول (Firebase Auth) مباشرة
   من صفحة "إدارة المستخدمين" — إنشاء / حذف / تغيير كلمة مرور — بدون
   فتح Firebase Console يدوياً.

   هذي العملية تحتاج صلاحيات Admin SDK الكاملة (مفتاح حساب خدمة)، وهذا
   المفتاح لازم يبقى بسيرفر موثوق فقط (هذي الدالة) وما ينكتب أبداً بكود
   يشتغل بالمتصفح، وإلا أي زائر يگدر يسحبه ويتحكم بكل حسابات التطبيق.
   انشرها بنفس مشروع Vercel اللي نشرت فيه api/upload-attachment.js،
   وحط رابطها بـ APP_CONFIG.ADMIN_USERS_ENDPOINT داخل firebase-config.js

   التثبيت:
     npm install firebase-admin
   متغيرات البيئة المطلوبة على Vercel:
     FIREBASE_SERVICE_ACCOUNT_B64 — محتوى ملف مفتاح حساب الخدمة (JSON)
       بصيغة Base64 بسطر واحد. شوف تعليمات الحصول عليه وترميزه
       بـ README.md، فقرة "إدارة المستخدمين".
   ========================================================= */

const admin = require("firebase-admin");

if (!admin.apps.length) {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  if (b64) {
    try {
      const serviceAccount = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
      admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    } catch (e) {
      console.error("FIREBASE_SERVICE_ACCOUNT_B64 غير صالح:", e);
    }
  }
}

const ERROR_MESSAGES = {
  "auth/email-already-exists": "هذا البريد الالكتروني مستخدم بحساب موجود أصلاً",
  "auth/invalid-password": "كلمة المرور لازم تكون 6 أحرف على الأقل",
  "auth/invalid-email": "صيغة البريد الالكتروني غير صحيحة",
  "auth/user-not-found": "الحساب غير موجود (ربما انحذف مسبقاً)",
};

export default async function handler(req, res) {
  // CORS: التطبيق منشور على نطاق مختلف (GitHub Pages) عن هذي الدالة (Vercel)
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  if (!admin.apps.length) {
    return res.status(500).json({ error: "لم يتم إعداد FIREBASE_SERVICE_ACCOUNT_B64 بمتغيرات بيئة Vercel" });
  }

  const { idToken, action, uid, email, password } = req.body || {};
  if (!idToken) return res.status(401).json({ error: "جلسة الدخول مفقودة" });

  // تحقق إن صاحب الطلب مسجل دخول فعلاً وإنه "مدير" بملف صلاحياته بـ Firestore
  // (نفس شرط isAdmin() بقواعد Firestore — بس هنا لازم نتحقق يدوياً لأن
  // Admin SDK يتجاوز كل قواعد الأمان العادية)
  let callerUid;
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    callerUid = decoded.uid;
  } catch (e) {
    return res.status(401).json({ error: "جلسة الدخول غير صالحة أو منتهية" });
  }

  try {
    const callerDoc = await admin.firestore().collection("users").doc(callerUid).get();
    const callerRole = callerDoc.exists ? callerDoc.data().role : null;
    if (callerRole !== "admin") {
      return res.status(403).json({ error: "هذي العملية خاصة بالمدير فقط" });
    }
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "تعذر التحقق من صلاحية المدير" });
  }

  try {
    if (action === "create") {
      if (!email || !password) return res.status(400).json({ error: "البريد الالكتروني وكلمة المرور مطلوبين" });
      const userRecord = await admin.auth().createUser({ email, password });
      return res.status(200).json({ uid: userRecord.uid });
    }

    if (action === "delete") {
      if (!uid) return res.status(400).json({ error: "uid مفقود" });
      if (uid === callerUid) return res.status(400).json({ error: "ما تگدر تحذف حسابك أنته شخصياً من هنا" });
      await admin.auth().deleteUser(uid);
      return res.status(200).json({ ok: true });
    }

    if (action === "setPassword") {
      if (!uid || !password) return res.status(400).json({ error: "uid وكلمة المرور الجديدة مطلوبين" });
      await admin.auth().updateUser(uid, { password });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "action غير معروف" });
  } catch (e) {
    console.error(e);
    return res.status(400).json({ error: ERROR_MESSAGES[e.code] || e.message || "فشلت العملية" });
  }
}
