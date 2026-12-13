export interface SmartSupportResult {
  reply: string;
  category: 'wallet' | 'account' | 'reels' | 'chat_live' | 'bug' | 'report' | 'general';
  priority: 'low' | 'normal' | 'high';
  summaryForAdmin: string;
  needsAdminReview: boolean;
}

export interface ArtisticSvgSpec {
  bgTop: string;
  bgBottom: string;
  glowColor: string;
  accentColor: string;
  secondaryColor: string;
  motif: 'desert' | 'city' | 'portrait' | 'abstract';
  titleAr: string;
  subtitleAr: string;
}

export function normalizeArabicSearch(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .trim();
}

function hasAny(normalizedText: string, keywords: string[]): boolean {
  return keywords.some((kw) => normalizedText.includes(normalizeArabicSearch(kw)));
}

export function generateBuiltInSupportReply(params: {
  message: string;
  userName?: string;
  username?: string;
}): SmartSupportResult {
  const raw = String(params.message || '').trim();
  const q = normalizeArabicSearch(raw);
  const firstName = (params.userName || 'صديقي').trim().split(/\s+/)[0] || 'صديقي';
  const handle = (params.username || 'user').replace(/^@+/, '') || 'user';

  const asksHumanAdmin = hasAny(q, [
    'مراجعه حسابي',
    'تحويل التذكره',
    'تحويل للاداره',
    'الاداره',
    'موظف',
    'بشري',
    'مسؤول',
    '@flosta',
    'flosta',
    'تواصل مع الاداره',
    'اكلم الاداره',
  ]);

  const asksPayoutIssue = hasAny(q, [
    'لم يصل',
    'ما وصل',
    'تاخر',
    'متاخر',
    'معلق',
    'مرفوض',
    'رفض',
    'مشكله في السحب',
    'السحب ما',
  ]);

  // 1) Sham Cash Withdrawals & Conversion
  if (
    hasAny(q, [
      'شام كاش',
      'sham',
      'سحب',
      'اسحب',
      'صرف',
      'تحويل النقاط',
      'سعر النقاط',
      'الحد الادنى',
      'دولار',
      'سنت',
      'محفظه',
    ]) &&
    !hasAny(q, ['مشاهدات الريلز', 'جمع النقاط', 'اعلان'])
  ) {
    const needsAdmin = asksHumanAdmin || asksPayoutIssue;
    return {
      reply:
        `أهلاً بك يا ${firstName}! إليك تفاصيل السحب عبر شام كاش في فلوستا:\n\n` +
        `• معادلة التحويل الرسمية: كل 50,000 نقطة = $0.50 (50 سنت).\n` +
        `• الحد الأدنى للسحب: 50,000 نقطة.\n` +
        `• خطوات السحب: افتح "المحفظة والأرباح" ← اختر "طلب سحب عبر شام كاش" ← أدخل رقم محفظة شام كاش وعدد النقاط ثم أرسل الطلب.\n\n` +
        `يصل الطلب مباشرة إلى غرفة الإدارة @flosta للمراجعة والتنفيذ. وإذا كان لديك طلب سحب معلق أو متأخر، اضغط على زر "تحويل التذكرة للإدارة (@flosta)" بالأعلى لمتابعته فوراً.`,
      category: 'wallet',
      priority: needsAdmin ? 'high' : 'normal',
      summaryForAdmin: `استفسار عن السحب عبر شام كاش من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: needsAdmin,
    };
  }

  // 2) Reel Views Reward / Daily Reel Task / Ads / Referrals / Earning Points
  if (
    hasAny(q, [
      'جمع النقاط',
      'كسب النقاط',
      'نقاط',
      'ارباح',
      'ربح',
      'مشاهدات',
      'مشاهده',
      'مهمه النشر',
      '3 ريلز',
      'ثلاث ريلز',
      'اعلان',
      'دعوه',
      'احاله',
      'اصدقاء',
      'الالف',
      '1000',
      'vpn',
    ])
  ) {
    if (hasAny(q, ['مشاهدات', 'مشاهده', 'مشكله في احتساب', 'ما انحسبت', 'لم تحتسب', '1000'])) {
      const hasProblem = hasAny(q, ['مشكله', 'لم تحتسب', 'ما انحسبت', 'لا تحتسب', 'ناقص', 'معلق']);
      return {
        reply:
          `أهلاً يا ${firstName}! بخصوص احتساب نقاط مشاهدات الريلز:\n\n` +
          `• تُحتسب مشاهدة واحدة فقط لكل مستخدم فريد يشاهد مقطعك (ولا تُحتسب مشاهداتك الشخصية لنفس المقطع لضمان العدالة).\n` +
          `• عند وصول إجمالي المشاهدات الحقيقية الفريدة إلى 1,000 مشاهدة، يتفعّل زر "استلام 1,000 نقطة" في قسم جني الأرباح ويتجدد العداد للألف التالية تلقائياً.\n` +
          `• تذكير: يجب أن يصل الرصيد إلى 50,000 نقطة للتحويل ($0.50) عبر شام كاش.\n\n` +
          `إذا لاحظت توقف العداد رغم وجود مشاهدات من حسابات أخرى، اضغط "تحويل التذكرة للإدارة (@flosta)" لفحص سجل حسابك يدوياً.`,
        category: 'wallet',
        priority: hasProblem ? 'high' : 'normal',
        summaryForAdmin: `استفسار حول احتساب مشاهدات الريلز من @${handle}: ${raw.slice(0, 110)}`,
        needsAdminReview: hasProblem || asksHumanAdmin,
      };
    }

    return {
      reply:
        `إليك طرق جمع النقاط المتاحة في قسم "جني الأرباح" (تعمل بدون VPN):\n\n` +
        `1) شاهد إعلاناً سريعاً (+20 نقطة): اضغط على البطاقة وانتظر مؤقت 5 ثوانٍ فقط.\n` +
        `2) مهمة النشر اليومية (+20 نقطة): انشر 3 مقاطع ريلز في اليوم واحتفظ بها 24 ساعة (حذف أي منها خلال 24 ساعة يخصم الـ 20 نقطة تلقائياً).\n` +
        `3) مكافأة مشاهدات الريلز (+1,000 نقطة): كل 1,000 مشاهدة حقيقية فريدة تتيح استلام 1,000 نقطة ويتجدد العداد للألف التالية.\n` +
        `4) دعوة الأصدقاء (+500 نقطة): شارك رابط دعوتك لتحصل على +500 نقطة عن كل صديق يسجل حساباً جديداً.\n\n` +
        `وعند جمع 50,000 نقطة يمكنك سحب $0.50 عبر شام كاش.`,
      category: 'wallet',
      priority: asksHumanAdmin ? 'high' : 'normal',
      summaryForAdmin: `استفسار عن جمع النقاط والأرباح من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: asksHumanAdmin,
    };
  }

  // 3) Blue Verification Badge
  if (hasAny(q, ['توثيق', 'الشاره', 'شاره', 'زرقاء', 'الزرقاء', 'موثق', 'علامه صح', 'badge'])) {
    return {
      reply:
        `أهلاً بك يا ${firstName}! بخصوص التوثيق بالشارة الزرقاء في فلوستا:\n\n` +
        `• تُمنح الشارة الزرقاء بعد مراجعة نشاط الحساب والتأكد من هويته الحقيقية ومحتواه الأصلي عبر فريق الإدارة @flosta.\n` +
        `• لحماية المبدعين، يتم قفل الاسم الكامل واسم المستخدم بعد التوثيق لمنع الانتحال.\n\n` +
        `لرفع طلب توثيق لحسابك @${handle} مباشرة، اضغط على زر "تحويل التذكرة للإدارة (@flosta)" بالأعلى وسيقوم المسؤولون بمراجعة ملفك الشخصي.`,
      category: 'account',
      priority: 'normal',
      summaryForAdmin: `طلب توثيق بالشارة الزرقاء من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: true,
    };
  }

  // 4) Publishing Terms, Rules, Ban Appeals & Reports
  if (
    hasAny(q, [
      'شروط النشر',
      'شروط',
      'قوانين',
      'سياسه',
      'مخالفه',
      'حظر',
      'محظور',
      'بلاغ',
      'ابلاغ',
      'حذف منشور',
      'فك الحظر',
    ])
  ) {
    const isBanOrReport = hasAny(q, ['حظر', 'محظور', 'فك الحظر', 'بلاغ', 'حذف منشور']);
    return {
      reply:
        `إليك أهم شروط النشر والأمان في مجتمع فلوستا:\n\n` +
        `• الالتزام بالمحتوى الأصلي والمحترم، ويُمنع نشر المحتوى العنيف أو المخالف أو المنتحل لأسماء وعلامات رسمية.\n` +
        `• لمهمة النشر اليومية (+20 نقطة): يُشترط عدم حذف أي من مقاطع الريلز الثلاثة خلال 24 ساعة من النشر.\n` +
        `• في حالات البلاغات أو الحظر، يمكنك توضيح التفاصيل والضغط على "تحويل التذكرة للإدارة (@flosta)" لمراجعتها من المشرفين.`,
      category: isBanOrReport ? 'report' : 'account',
      priority: isBanOrReport ? 'high' : 'normal',
      summaryForAdmin: `استفسار عن القوانين/البلاغات من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: isBanOrReport || asksHumanAdmin,
    };
  }

  // 5) Reels, Video, Sound & Playback Issues
  if (hasAny(q, ['ريلز', 'فيديو', 'صوت', 'تداخل', 'كتم', 'ايقاف', 'تشغيل', 'سحب ذكي', 'الشاشه السوداء'])) {
    return {
      reply:
        `أهلاً يا ${firstName}! إليك حلول تشغيل الفيديو والصوت في الريلز:\n\n` +
        `• يعمل في فلوستا الفيديو الظاهر حالياً فقط على الشاشة، وتتوقف وتُكتم الفيديوهات الأخرى تلقائياً لمنع تداخل الأصوات.\n` +
        `• اضغط ضغطة واحدة على الفيديو لإيقافه مؤقتاً أو استئنافه، واستخدم زر الصوت الموجود على الشاشة لكتم/تشغيل الصوت.\n` +
        `• للعودة للأعلى بسرعة استخدم السحب الذكي للأسفل أو زر "السابق / الأعلى"، ولعرض عدد مشاهدات كل ريلز ادخل إلى الملف الشخصي لصاحب الفيديو.\n` +
        `• إذا استمر تعليق الفيديو، اسحب الشاشة للأسفل لتحديث الصفحة وتأكد من سرعة الاتصال.`,
      category: 'reels',
      priority: asksHumanAdmin ? 'high' : 'normal',
      summaryForAdmin: `استفسار تقني عن الريلز/الصوت من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: asksHumanAdmin,
    };
  }

  // 6) Account Switching, Recovery, Pull-to-Refresh, Chat, Live, Technical Bugs
  if (
    hasAny(q, [
      'تبديل الحسابات',
      'اضافه حساب',
      'نسيت',
      'كلمه المرور',
      'استرجاع',
      'تسجيل الدخول',
      'جيميل',
      'تحديث الصفحه',
      'اسحب',
      'دردشه',
      'محادثه',
      'مجموعه',
      'بث',
      'مكالمه',
      'ثيم',
      'خلفيه',
      'عطل',
      'خطا',
      'مشكله',
      'لا يعمل',
    ])
  ) {
    const isBug = hasAny(q, ['عطل', 'خطا', 'مشكله', 'لا يعمل', 'لا يفتح', 'تسجيل خروج']);
    return {
      reply:
        `أهلاً بك يا ${firstName}! إليك الحلول السريعة لأبرز إعدادات التطبيق:\n\n` +
        `• تحديث الصفحة: اسحب للأسفل من أعلى الرئيسية أو الريلز أو البروفايل أو المحادثات لتحديث المحتوى فوراً دون تسجيل خروج.\n` +
        `• تبديل الحسابات: اضغط على اسم المستخدم أعلى البروفايل للتبديل بلمسة واحدة أو إضافة حساب جديد.\n` +
        `• استرجاع كلمة المرور: استخدم خيار استرجاع الحساب في شاشة الدخول عبر بريد Gmail أو رقم الجوال المسجل.\n` +
        `• إذا كنت تواجه عطلاً محدداً، اكتب تفاصيله أو اضغط "تحويل التذكرة للإدارة (@flosta)" وسيتابعه فريقنا معك.`,
      category: isBug ? 'bug' : 'account',
      priority: isBug ? 'high' : 'normal',
      summaryForAdmin: `دعم تقني/حساب من @${handle}: ${raw.slice(0, 110)}`,
      needsAdminReview: isBug || asksHumanAdmin,
    };
  }

  // 7) Explicit Escalation to @flosta Admin Room
  if (asksHumanAdmin) {
    return {
      reply:
        `بالتأكيد يا ${firstName}! تم توثيق رسالتك وتجهيزها للمراجعة البشرية من قِبل الإدارة الرسمية @flosta.\n\n` +
        `اكتب أي تفاصيل إضافية تود إرفاقها (مثل اسم المستخدم، رقم محفظة شام كاش، أو لقطة وصف المشكلة)، كما يمكنك الضغط على "تحويل التذكرة للإدارة (@flosta)" لرفع الأولوية فوراً.`,
      category: 'general',
      priority: 'high',
      summaryForAdmin: `طلب مراجعة بشرية من @${handle}: ${raw.slice(0, 120)}`,
      needsAdminReview: true,
    };
  }

  // 8) Greeting / General Inquiry
  if (hasAny(q, ['مرحبا', 'اهلا', 'السلام', 'هلو', 'هاي', 'صباح', 'مساء', 'كيف حالك', 'شكرا', 'يعطيك العافيه'])) {
    return {
      reply:
        `أهلاً وسهلاً بك يا ${firstName} في فريق الدعم الفني الذكي لفلوستا!\n\n` +
        `يمكنني مساعدتك فوراً في:\n` +
        `• طريقة السحب عبر شام كاش (50,000 نقطة = $0.50)\n` +
        `• جمع النقاط ومكافآت الريلز والدعوات\n` +
        `• التوثيق بالشارة الزرقاء وشروط النشر\n` +
        `• حل أي مشكلة في الفيديو أو المحادثات أو الحساب\n\n` +
        `اكتب سؤالك الآن أو استخدم زر "تحويل التذكرة للإدارة (@flosta)" عند الحاجة لمراجعة بشرية.`,
      category: 'general',
      priority: 'low',
      summaryForAdmin: `تحية وبداية محادثة دعم من @${handle}`,
      needsAdminReview: false,
    };
  }

  return {
    reply:
      `أهلاً بك يا ${firstName}! استلمنا استفسارك بنجاح.\n\n` +
      `إذا كان سؤالك حول المحفظة والسحب عبر شام كاش (50,000 نقطة = $0.50)، أو مكافآت الريلز (+20 نقطة يومياً و+1,000 نقطة لكل 1,000 مشاهدة حقيقية)، أو التوثيق بالشارة الزرقاء، أخبرني بالتفصيل وسأعطيك الخطوات الكاملة فوراً.\n\n` +
      `كما تم حفظ هذه التذكرة، ويمكنك الضغط على "تحويل التذكرة للإدارة (@flosta)" إذا أردت مراجعة بشرية مباشرة.`,
    category: 'general',
    priority: 'normal',
    summaryForAdmin: `استفسار دعم فني من @${handle}: ${raw.slice(0, 120)}`,
    needsAdminReview: true,
  };
}

export function pickBuiltInArtSpec(message: string): { reply: string; spec: ArtisticSvgSpec } {
  const q = normalizeArabicSearch(message);
  if (hasAny(q, ['صحراء', 'غروب', 'شمس', 'رمال', 'جمل', 'نخيل'])) {
    return {
      reply: 'تفضل، صممت لك لوحة فنية دافئة مستوحاة من سحر الغروب والصحراء! يمكنك حفظها أو مشاركتها مباشرة.',
      spec: {
        bgTop: '#1a0b2e',
        bgBottom: '#4a1942',
        glowColor: '#fb7185',
        accentColor: '#f59e0b',
        secondaryColor: '#c084fc',
        motif: 'desert',
        titleAr: 'سحر الغروب الذهبي',
        subtitleAr: 'تصميم فني خاص من Flosta AI',
      },
    };
  }
  if (hasAny(q, ['مدينه', 'ليل', 'ابراج', 'نيون', 'مستقبل', 'سياره'])) {
    return {
      reply: 'تفضل، أبدعت لك تصميماً ليلياً مستقبلياً بأضواء النيون وأفق المدينة الساحر!',
      spec: {
        bgTop: '#020617',
        bgBottom: '#0f172a',
        glowColor: '#38bdf8',
        accentColor: '#22d3ee',
        secondaryColor: '#818cf8',
        motif: 'city',
        titleAr: 'أفق مدينة النيون',
        subtitleAr: 'إبداع بصري من Flosta AI',
      },
    };
  }
  if (hasAny(q, ['شخص', 'بورتريه', 'صوره شخصيه', 'افتار', 'بروفايل', 'شعار', 'لوجو'])) {
    return {
      reply: 'تفضل، جهزت لك تصميماً أنيقاً وعصرياً يناسب صورتك الشخصية أو شعار حسابك في فلوستا!',
      spec: {
        bgTop: '#090d16',
        bgBottom: '#1e1b4b',
        glowColor: '#38bdf8',
        accentColor: '#f472b6',
        secondaryColor: '#a78bfa',
        motif: 'portrait',
        titleAr: 'هوية فلوستا الإبداعية',
        subtitleAr: 'صُمم خصيصاً لك بواسطة Flosta AI',
      },
    };
  }
  return {
    reply: 'تفضل، صممت لك هذه اللوحة التجريدية الفاخرة بألوان متناغمة! يمكنك حفظها الآن.',
    spec: {
      bgTop: '#09090b',
      bgBottom: '#172554',
      glowColor: '#38bdf8',
      accentColor: '#f59e0b',
      secondaryColor: '#818cf8',
      motif: 'abstract',
      titleAr: 'لوحة إبداعية حديثة',
      subtitleAr: 'من إبداع مساعد فلوستا الذكي',
    },
  };
}

export function generateBuiltInFlostaAiReply(params: {
  message: string;
  userName?: string;
}): { reply: string; needsImage?: boolean; artSpec?: ArtisticSvgSpec } {
  const raw = String(params.message || '').trim();
  const q = normalizeArabicSearch(raw);
  const firstName = (params.userName || 'صديقي').trim().split(/\s+/)[0] || 'صديقي';

  const wantsImage =
    /(ارسم\s+لي|صمم\s+لي|اصنع\s+لي|انشئ\s+لي|سوي\s+لي|اعمل\s+لي|ارسم\s+صوره|صمم\s+صوره|صمم\s+شعار|ارسم\s+لوحه|draw\s+me|design\s+me|design\s+a\s+logo|generate\s+image|create\s+image)/i.test(
      q
    );

  if (wantsImage) {
    const art = pickBuiltInArtSpec(raw);
    return {
      reply: art.reply,
      needsImage: true,
      artSpec: art.spec,
    };
  }

  // Content / Reels / Caption ideas
  if (hasAny(q, ['فكره', 'افكار', 'محتوي', 'كابشن', 'هاشتاج', 'وصف', 'سكريبت', 'ترند', 'تصوير'])) {
    return {
      reply:
        `إليك 3 أفكار جاهزة وسريعة لريلز ينتشر بقوة على فلوستا يا ${firstName}:\n\n` +
        `1) "3 أشياء تتمنى لو عرفتها قبل..." (فيديو 15 ثانية بإيقاع سريع وعنوان مشوق).\n` +
        `2) كواليس يومك أو مهارة تتقنها في 20 ثانية مع نص قصير على الشاشة.\n` +
        `3) سؤال تفاعلي للمتابعين في نهاية المقطع مثل: "برأيك أي خيار أفضل؟ اكتب في التعليقات!".\n\n` +
        `أخبرني بمجال حسابك (ترفيه، تقنية، رياضة، يوميات...) لأكتب لك نصاً وكابشن مخصصين له!`,
    };
  }

  // Flosta App Features & Wallet / Sham Cash / Support Topics
  if (
    hasAny(q, [
      'شام كاش',
      'sham',
      'سحب',
      'نقاط',
      'ارباح',
      'توثيق',
      'شاره',
      'شروط النشر',
      'مشاهدات',
      'ريلز',
      'تبديل',
      'دعم',
      'فلوستا',
    ])
  ) {
    const supportMatch = generateBuiltInSupportReply({
      message: raw,
      userName: params.userName,
      username: 'flosta_user',
    });
    return { reply: supportMatch.reply };
  }

  // Greetings & Friendly Banter
  if (hasAny(q, ['مرحبا', 'اهلا', 'السلام', 'هلو', 'هاي', 'صباح', 'مساء', 'كيف حالك', 'اخبارك', 'من انت', 'شو بتسوي'])) {
    return {
      reply:
        `أهلاً بك يا ${firstName}! أنا Flosta AI (@flosta_ai)، مساعدك الذكي داخل فلوستا.\n` +
        `أستطيع مساعدتك في اقتراح أفكار ريلز ومنشورات جذابة، كتابة أوصاف إبداعية، الإجابة عن أسئلة الأرباح والسحب عبر شام كاش، أو تصميم لوحة فنية لك (مثلاً اكتب: "صمم لي صورة مدينة نيون"). كيف أساعدك الآن؟`,
    };
  }

  if (hasAny(q, ['شكرا', 'يسلمو', 'ممتاز', 'رائع', 'كفو', 'عظيم', 'حبيبي'])) {
    return {
      reply: `على الرحب والسعة دائماً يا ${firstName}! أنا هنا في أي وقت إذا احتجت فكرة ريلز جديدة، تصميماً إبداعياً، أو أي مساعدة داخل فلوستا.`,
    };
  }

  // General Natural Arabic Assistant Fallback
  return {
    reply:
      `أهلاً يا ${firstName}! فهمت رسالتك حول "${raw.slice(0, 60)}${raw.length > 60 ? '...' : ''}".\n\n` +
      `يمكنني مساعدتك فوراً في هذا الموضوع أو داخل فلوستا:\n` +
      `• إذا كنت تبحث عن أفكار محتوى أو كتابة نص/كابشن، أخبرني بالتفاصيل وسأصيغ لك أفضل خيارات.\n` +
      `• وإذا كان استفسارك عن الأرباح والسحب عبر شام كاش (50,000 نقطة = $0.50) أو التوثيق أو حل مشكلة تقنية، يمكنك أيضاً فتح "فريق الدعم الفني" لتسجيل تذكرة ومراجعتها من الإدارة @flosta.`,
  };
}
