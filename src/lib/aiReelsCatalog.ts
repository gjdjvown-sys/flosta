import { AiReelCategory, AiReelMood, FlostaUser, PostComment, PostItem } from '../types';

function makeSvgAvatar(bgTop: string, bgBottom: string, emoji: string, ring: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBottom}"/>
      </linearGradient>
    </defs>
    <rect width="120" height="120" rx="60" fill="url(#g)"/>
    <circle cx="60" cy="60" r="54" fill="none" stroke="${ring}" stroke-width="3" opacity="0.55"/>
    <text x="60" y="75" font-size="52" text-anchor="middle">${emoji}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const AI_REEL_CREATORS: Record<string, FlostaUser> = {
  ai_creator_abu_sarhan: {
    id: 'ai_creator_abu_sarhan',
    username: 'abu_sarhan',
    fullName: 'أبو سرحان 😂',
    bio: 'سوالف أبو سرحان والمقالب اليومية بالذكاء الاصطناعي · ضحك على مدار الساعة ☕🎭',
    avatar: makeSvgAvatar('#1e1b4b', '#f59e0b', '🧔', '#fde68a'),
    passwordHash: '',
    verified: true,
    isVirtualFan: true,
    followersCount: 184200,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: 1730000000000,
  },
  ai_creator_couples: {
    id: 'ai_creator_couples',
    username: 'zawj_w_zawja',
    fullName: 'يوميات زوجين 💍',
    bio: 'مواقف الزوج والزوجة المضحكة بالذكاء الاصطناعي · شو نطبخ اليوم؟ 😂❤️',
    avatar: makeSvgAvatar('#be185d', '#fb7185', '💑', '#fbcfe8'),
    passwordHash: '',
    verified: true,
    isVirtualFan: true,
    followersCount: 162900,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: 1730000000001,
  },
  ai_creator_comedy: {
    id: 'ai_creator_comedy',
    username: 'flosta_comedy',
    fullName: 'فلوستا كوميدي 🤣',
    bio: 'مواقف مضحكة ويومية خفيفة بالذكاء الاصطناعي · طاقة إيجابية وضحك سريع ⚡',
    avatar: makeSvgAvatar('#0f172a', '#0284c7', '🤣', '#7dd3fc'),
    passwordHash: '',
    verified: true,
    isVirtualFan: true,
    followersCount: 215400,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: 1730000000002,
  },
  ai_creator_diwaniya: {
    id: 'ai_creator_diwaniya',
    username: 'shabab_diwaniya',
    fullName: 'ديوانية الشباب ☕',
    bio: 'سوالف القعدة والربع والنكت السريعة بالذكاء الاصطناعي 🫖😂',
    avatar: makeSvgAvatar('#064e3b', '#10b981', '☕', '#a7f3d0'),
    passwordHash: '',
    verified: true,
    isVirtualFan: true,
    followersCount: 129600,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: 1730000000003,
  },
  ai_creator_hikam: {
    id: 'ai_creator_hikam',
    username: 'hikam_ai',
    fullName: 'طرائف وحكم ذكية ✨',
    bio: 'قصف جبهات وطرائف وحكم ساخرة من صنع الذكاء الاصطناعي 🧠🔥',
    avatar: makeSvgAvatar('#3b0764', '#a855f7', '✨', '#e9d5ff'),
    passwordHash: '',
    verified: true,
    isVirtualFan: true,
    followersCount: 147800,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: 1730000000004,
  },
};

export const AI_REEL_GRADIENTS: Record<AiReelCategory, string[]> = {
  abu_sarhan: [
    'linear-gradient(155deg, #181028 0%, #3b1d4a 45%, #b45309 100%)',
    'linear-gradient(155deg, #0f172a 0%, #1e293b 48%, #d97706 100%)',
    'linear-gradient(155deg, #1c1917 0%, #44403c 50%, #ea580c 100%)',
    'linear-gradient(155deg, #17153b 0%, #2e236c 55%, #ca8a04 100%)',
  ],
  couples: [
    'linear-gradient(155deg, #2d0a20 0%, #831843 50%, #e11d48 100%)',
    'linear-gradient(155deg, #1e1b4b 0%, #6d28d9 48%, #ec4899 100%)',
    'linear-gradient(155deg, #3b0764 0%, #9d174d 52%, #f43f5e 100%)',
    'linear-gradient(155deg, #18181b 0%, #701a75 50%, #fb7185 100%)',
  ],
  comedy: [
    'linear-gradient(155deg, #09090b 0%, #0369a1 52%, #06b6d4 100%)',
    'linear-gradient(155deg, #064e3b 0%, #047857 50%, #0ea5e9 100%)',
    'linear-gradient(155deg, #111827 0%, #1d4ed8 55%, #7c3aed 100%)',
    'linear-gradient(155deg, #0c0a09 0%, #0f766e 50%, #22c55e 100%)',
  ],
  witty: [
    'linear-gradient(155deg, #1e1b4b 0%, #4c1d95 50%, #2563eb 100%)',
    'linear-gradient(155deg, #09090b 0%, #312e81 55%, #9333ea 100%)',
    'linear-gradient(155deg, #022c22 0%, #134e4a 52%, #4338ca 100%)',
    'linear-gradient(155deg, #171717 0%, #581c87 55%, #db2777 100%)',
  ],
};

export const AI_CATEGORY_META: Record<
  AiReelCategory,
  { ar: string; en: string; creatorId: string; mood: AiReelMood }
> = {
  abu_sarhan: {
    ar: 'سوالف أبو سرحان',
    en: 'Abu Sarhan Skits',
    creatorId: 'ai_creator_abu_sarhan',
    mood: 'sarcastic',
  },
  couples: {
    ar: 'مواقف زوجية',
    en: 'Couples Comedy',
    creatorId: 'ai_creator_couples',
    mood: 'upbeat',
  },
  comedy: {
    ar: 'موقف مضحك',
    en: 'Daily Comedy',
    creatorId: 'ai_creator_comedy',
    mood: 'upbeat',
  },
  witty: {
    ar: 'طرائف وحكم ذكية',
    en: 'Witty Humor',
    creatorId: 'ai_creator_hikam',
    mood: 'chill',
  },
};

interface CuratedScript {
  category: AiReelCategory;
  speakerA: string;
  lineA: string;
  speakerB?: string;
  lineB?: string;
  punchline: string;
  emoji: string;
  caption: string;
  creatorId?: string;
}

const CURATED_SCRIPTS: CuratedScript[] = [
  // ================= أبو سرحان (Abu Sarhan) =================
  {
    category: 'abu_sarhan',
    speakerA: 'أم سرحان',
    lineA: 'أبو سرحان، الجيران جابوا شاشة 85 بوصة جديدة، متى نجيب مثلهم؟',
    speakerB: 'أبو سرحان',
    lineB: 'والله يا أم سرحان، الشاشة الكبيرة تخرّب العيون.. خلينا عالراديو أصح للنظر!',
    punchline: 'اقتصاد أبو سرحان: الصحة أهم من الميزانية 😂📺',
    emoji: '🧔',
    caption: 'أبو سرحان لما يهرب من المصاريف بأسلوب دبلوماسي 😂 #ابو_سرحان #ضحك',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أبو سرحان في الكراج',
    lineA: 'يا معلم السيارة فيها صوت غريب لما أمشي بسرعة 120!',
    speakerB: 'الميكانيكي',
    lineB: 'الحل بسيط يا أبو سرحان.. امشِ 80 وما تسمعه!',
    punchline: 'أبو سرحان عطاه 50 ألف بقشيش من قوة الإقناع 🔧🤣',
    emoji: '🚗',
    caption: 'أبو سرحان عند الميكانيكي.. استشارة هندسية فاخرة 🤣 #ابو_سرحان',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'صاحب أبو سرحان',
    lineA: 'ليش دايماً تطلع من المطعم قبل ما تنزل الفاتورة بدقيقتين؟',
    speakerB: 'أبو سرحان',
    lineB: 'أشغّل السيارة عشان ما تبرد يا خوي، الجو صقيع!',
    punchline: 'والعزيمة كانت في شهر أغسطس والحرارة 46 ☀️😂',
    emoji: '☕',
    caption: 'تكتيك أبو سرحان التاريخي وقت الحساب 😂☕ #ابو_سرحان #شباب',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أبو سرحان',
    lineA: 'يا دكتور كل ما أشرب شاي بحس بوجع في عيني اليمين!',
    speakerB: 'الدكتور',
    lineB: 'جرب تشيل المعلقة من الكاسة قبل ما تشرب يا حاج أبو سرحان!',
    punchline: 'تشخيص طبي من العيار الثقيل 🥄🤣',
    emoji: '🫖',
    caption: 'أبو سرحان لما يروح لدكتور عيون لأول مرة 😂🫖 #ابو_سرحان #نكت',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'سرحان الصغير',
    lineA: 'بابا، الأستاذ اليوم سألني سؤال محد عرف يجاوبه غيري!',
    speakerB: 'أبو سرحان بفخر',
    lineB: 'كفو يا ولد أبوك! شو كان السؤال؟',
    punchline: 'قالهم: مين اللي ما حل الواجب اليوم؟ 😂📚',
    emoji: '🎒',
    caption: 'فخر أبو سرحان تحوّل لكبسة زر في ثانية 😂📚 #ابو_سرحان',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أبو سرحان بالدايت',
    lineA: 'قررت أبدأ دايت قاسي جداً من اليوم.. ما رح آكل غير أكل خفيف!',
    speakerB: 'أم سرحان',
    lineB: 'وشو هالصينية اللي قدامك؟',
    punchline: 'هذا منسف لايت.. الخروف كان يمشي بالجم 🐑💪😂',
    emoji: '🍖',
    caption: 'دايت أبو سرحان المعتمد عالمياً 😂🍖 #ابو_سرحان #دايت',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أبو سرحان',
    lineA: 'ليش الناس دايماً تسألني: كيف صرت بهالهدوء النفسي؟',
    speakerB: 'أبو سرحان يكمل',
    lineB: 'لأني أسمع الكلام من هالأذن وأطلعه من الأذن الثانية بسرعة الضوء!',
    punchline: 'الحكمة السرحانية: طنّش تعش تنتعش 😌☕',
    emoji: '🧘‍♂️',
    caption: 'سر راحة البال عند أبو سرحان 😌☕ #ابو_سرحان',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'الجار',
    lineA: 'يا أبو سرحان سيارتك صارلها ساعة تصفر، ما تسمع الإنذار؟',
    speakerB: 'أبو سرحان من الشباك',
    lineB: 'إلا أسمعه.. بس أحب أتأكد إنها لسه موجودة وما حدا سرقها!',
    punchline: 'نظام حماية مجاني على حساب هدوء الحارة 🚨😂',
    emoji: '🚨',
    caption: 'أبو سرحان ونظام الإنذار الذكي 😂🚨 #ابو_سرحان',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أم سرحان',
    lineA: 'أبو سرحان، وين الهدية اللي وعدتني فيها بعيد زواجنا؟',
    speakerB: 'أبو سرحان',
    lineB: 'شوفي برّا من الشباك.. شايفة السيارة الحمراء اللي عند البوابة؟',
    punchline: 'جبتلك خلاط بنفس لونها بالضبط 🥤😂',
    emoji: '🎁',
    caption: 'مفاجأة أبو سرحان الأسطورية لعيد الزواج 😂🎁 #ابو_سرحان',
  },
  {
    category: 'abu_sarhan',
    speakerA: 'أبو سرحان في الديوانية',
    lineA: 'أنا لما كنت بعمركم كنت أشتغل 18 ساعة وأنام واقف!',
    speakerB: 'واحد من الشباب',
    lineB: 'طيب والحين يا عم أبو سرحان؟',
    punchline: 'الحين أنام 18 ساعة وأتعب وأنا قاعد 😂🛋️',
    emoji: '🛋️',
    caption: 'أبو سرحان يحكي بطولات الشباب للشباب 🤣🛋️ #ابو_سرحان',
    creatorId: 'ai_creator_diwaniya',
  },

  // ================= مواقف زوجية (Couples) =================
  {
    category: 'couples',
    speakerA: 'الزوجة',
    lineA: 'حبيبي، شو نفسك نطبخ اليوم عالغداء؟ اختار أي شي ببالك!',
    speakerB: 'الزوج',
    lineB: 'والله مشتهي مقلوبة أو صينية دجاج بالفرن.',
    punchline: 'الزوجة: لا ثقيلة عالصيف، خلص بسوي معكرونة.. ليش سألتيه من الأساس؟ 😂🍝',
    emoji: '🍲',
    caption: 'اللغز الأزلي بين الزوج والزوجة على الغداء 😂🍲 #زوجين #ضحك',
  },
  {
    category: 'couples',
    speakerA: 'الزوج',
    lineA: 'حبيبتي طالعة 5 دقايق؟ تأخرنا على العزيمة!',
    speakerB: 'الزوجة من الغرفة',
    lineB: 'دقيقتين بس عم أحط الكحل، لا تستعجلني!',
    punchline: 'الزوج بعد ساعة ونص: غيّر زيت السيارة وراجع الجريدة وما زالت دقيقتين ⏳😂',
    emoji: '💄',
    caption: 'دقيقتين عند الزوجة بالتوقيت العالمي = ساعة ونص 😂💄 #مواقف_زوجية',
  },
  {
    category: 'couples',
    speakerA: 'الزوجة بزعل',
    lineA: 'خلاص روح اسهر مع أصحابك عادي، أنا مو زعلانة أبداً.. ع راحتك!',
    speakerB: 'الذكاء الاصطناعي يحذر',
    lineB: 'تحذير أحمر: كلمة "ع راحتك" تعني أن خروجك سيكلفك شنطة + عشا + تبرير لمدة أسبوع!',
    punchline: 'الزوج: أصلاً الجو برّا مو حلو، بجلس معك نشوف مسلسل 😅📺',
    emoji: '🚨',
    caption: 'ترجمة فورية لكلمة "عادي ع راحتك" من الزوجة 😂🚨 #زوجين',
  },
  {
    category: 'couples',
    speakerA: 'الزوج في المول',
    lineA: 'قلتي بنشتري غرض واحد سريع ونرجع البيت فوراً!',
    speakerB: 'الزوجة بـ 6 أكياس',
    lineB: 'ما لقيت مقاسي، بس لقيت تخفيض 70% ما يتفوّت حرام نتركه!',
    punchline: 'الميزانية تبكي في زاوية المحل 🛍️💸😂',
    emoji: '🛍️',
    caption: 'جملة "غرض واحد بس" في قاموس التسوق الزوجي 🛍️😂 #زوجين',
  },
  {
    category: 'couples',
    speakerA: 'الزوجة الساعة 1 بالليل',
    lineA: 'يا الله شو مشتهية شاورما زيادة ثوم مع بيبسي بارد الحين!',
    speakerB: 'الزوج بنص عين',
    lineB: 'بس قبل ساعتين قلتي عاملة دايت ومستحيل آكل بالليل!',
    punchline: 'الزوجة: البطن ما له دخل بالوعود، البس جاكيتك بسرعة 🌯😂',
    emoji: '🌯',
    caption: 'جوع آخر الليل يلغي كل اتفاقيات الدايت بين الزوجين 😂🌯 #مواقف_زوجية',
  },
  {
    category: 'couples',
    speakerA: 'الزوجة',
    lineA: 'لو حلمت إني تزعلت منك بالمنام، شو تسوي أول ما تصحى؟',
    speakerB: 'الزوج',
    lineB: 'أعتذر وأجيبلك قهوة وأصالحك فوراً عشان ما تكبر المشكلة!',
    punchline: 'لأنه يعرف الحلم رح يتحول لمحكمة عسكرية في الفطور ☕😂',
    emoji: '💭',
    caption: 'الزوج الذكي يتعامل مع أحلام زوجته كأمر واقع 😂💭 #زوجين',
  },
  {
    category: 'couples',
    speakerA: 'الزوج بالصيف',
    lineA: 'مين طفى المكيف؟ الغرفة صارت فرن!',
    speakerB: 'الزوجة ببطانية شتوية',
    lineB: 'بردانة والله، درجة 26 مثل القطب الشمالي!',
    punchline: 'صراع الريموت المستمر في كل بيت عربي ❄️🔥😂',
    emoji: '❄️',
    caption: 'حرب المكيف الأبدية بين الزوج والزوجة ❄️🔥 #زوجين #ضحك',
  },
  {
    category: 'couples',
    speakerA: 'الزوج',
    lineA: 'تخيلي يا حياتي، اليوم واحد بالشارع قالي شكلك أصغر من عمرك بـ 10 سنين!',
    speakerB: 'الزوجة بابتسامة بريئة',
    lineB: 'أكيد كان يقصد عقلك يا روحي.. الله يطوّل بعمرك!',
    punchline: 'قصف جبهات مع جرعة حب خفيفة 😂💘',
    emoji: '💘',
    caption: 'لما الزوجة تقصف الجبهة بابتسامة لطيفة 😂💘 #مواقف_زوجية',
  },
  {
    category: 'couples',
    speakerA: 'الزوجة',
    lineA: 'أحس إني زدت كيلو هالأسبوع، صحيح؟',
    speakerB: 'الزوج بخبرة 10 سنين',
    lineB: 'بالعكس! نحفانة ومنورة، الميزان أكيد خربان بنرميه بكرة!',
    punchline: 'إجابة دبلوماسية تضمن السلام العالمي داخل البيت 🕊️😂',
    emoji: '⚖️',
    caption: 'أخطر سؤال ممكن يواجهه الزوج.. والنجاة منه بكلمتين 😂⚖️ #زوجين',
  },
  {
    category: 'couples',
    speakerA: 'الزوج',
    lineA: 'ليش مصورة الأكل 14 صورة قبل ما آكل لقمة؟ برد الصحن!',
    speakerB: 'الزوجة',
    lineB: 'لازم أنزل الستوري بزاوية الإضاءة الصح، انتظر ثانية بس!',
    punchline: 'الأكل برد والستوري جابت 500 مشاهدة بدون ما حد يعزمه 😂📸',
    emoji: '📸',
    caption: 'بروتوكول التصوير قبل الأكل عند الزوجات 😂📸 #زوجين',
  },

  // ================= مواقف مضحكة (Daily Comedy) =================
  {
    category: 'comedy',
    speakerA: 'أنا الساعة 11 بالليل',
    lineA: 'بكرة بصحى 6 الصبح، أشرب قهوة، أقرأ كتاب، وأرتب حياتي كلها!',
    speakerB: 'أنا الساعة 8:15 الصبح',
    lineB: 'كم غفوة باقيلي قبل ما ينطردوني من الدوام؟',
    punchline: 'الفرق بين خطط الليل وواقع الصباح 😂⏰',
    emoji: '⏰',
    caption: 'حماسة الليل لما تصطدم بواقع المنبه الصباحي 😂⏰ #مضحك',
  },
  {
    category: 'comedy',
    speakerA: 'الراتب يوم 1 بالشهر',
    lineA: 'أهلاً وسهلاً! نورت الحساب البنكي يا ملك!',
    speakerB: 'الراتب يوم 4 بالشهر',
    lineB: 'يا جماعة، كان هنا منذ قليل.. مين شافه؟',
    punchline: 'أسرع ضيف شرف في التاريخ البشري 💸😂',
    emoji: '💸',
    caption: 'الراتب يزورنا زيارة خاطفة ويرحل بصمت 💸😂 #ضحك',
  },
  {
    category: 'comedy',
    speakerA: 'صديقي في المطعم',
    lineA: 'أنا شبعان والله ما رح أطلب شيء، خذ راحتك انت!',
    speakerB: 'بعد 3 دقائق من وصول البطاطا',
    lineB: 'يا سلام شكلها مقرمشة، أذوق حبة وحدة بس.. ثم نصف الصحن!',
    punchline: 'أخطر كذبة في الصداقة: "ما رح آكل شي" 🍟😂',
    emoji: '🍟',
    caption: 'الصديق اللي دايماً "شبعان" وقت الطلب فقط 🍟😂 #شباب',
    creatorId: 'ai_creator_diwaniya',
  },
  {
    category: 'comedy',
    speakerA: 'تلفوني والبطارية 2%',
    lineA: 'البطارية تشتغل 3 ساعات كاملة وأنا أراقبها بخوف!',
    speakerB: 'تلفوني والبطارية 100%',
    lineB: 'خلال نص ساعة ينزل 40% بس عشان فتحت الكاميرا!',
    punchline: 'الـ 1% الأخيرة عندها طاقة نووية مخفية 🔋😂',
    emoji: '🔋',
    caption: 'فيزياء البطارية الغريبة في كل موبايل 😂🔋 #مضحك',
  },
  {
    category: 'comedy',
    speakerA: 'أمي لما تضيع شيء بالبيت',
    lineA: 'لو جيت وطلّعته الحين قدامك، شو رح يصير؟',
    speakerB: 'أنا بعد ما دورت نص ساعة',
    lineB: 'مستحيل يا ماما، ما هو موجود أصلاً!',
    punchline: 'تجي تمد إيدها وتطلّعه من نفس المكان اللي فتشت فيه 5 مرات 👀😂',
    emoji: '🔍',
    caption: 'قدرة الأمهات الخارقة في إيجاد الأشياء المختفية 👀😂 #ضحك',
  },
  {
    category: 'comedy',
    speakerA: 'الدكتور في العيادة',
    lineA: 'شو بتشتكي يا بطل؟',
    speakerB: 'المريض',
    lineB: 'والله بحثت في جوجل وطلع عندي 4 أمراض نادرة!',
    punchline: 'نصيحة AI: لا تسأل جوجل عن وجع راسك، بيوديك لوصيتك 😂🩺',
    emoji: '🩺',
    caption: 'لما تشخص نفسك بالإنترنت قبل ما تروح للدكتور 😂🩺 #مضحك',
  },
  {
    category: 'comedy',
    speakerA: 'المتصل الغريب',
    lineA: 'ألو، عرفتني؟ خمن مين أنا من صوتي!',
    speakerB: 'أنا',
    lineB: 'أكيد أبو خالد صح؟ أهلاً أهلاً يا غالي!',
    punchline: 'أنا أختك يا حمار.. ليش تحفظ رقمي بدون اسم؟ 📞😂',
    emoji: '📞',
    caption: 'أسوأ فخ بالمكالمات: "خمن مين معك؟" 😂📞 #ضحك',
  },
  {
    category: 'comedy',
    speakerA: 'شلة السفر',
    lineA: 'بنجهز جدول رحلة أسطوري من الفجر، كل دقيقة محسوبة!',
    speakerB: 'أرض الواقع بالفندق',
    lineB: 'صحينا الساعة 3 العصر وطلبنا برجر بالغرفة ونمنا ثاني!',
    punchline: 'أفخم استجمام في تاريخ الجروب 🛌🍔😂',
    emoji: '✈️',
    caption: 'خطط السفر مقابل الواقع الكسول 😂✈️ #شباب',
    creatorId: 'ai_creator_diwaniya',
  },

  // ================= طرائف وحكم ذكية (Witty Humor) =================
  {
    category: 'witty',
    speakerA: 'حكمة ساخرة',
    lineA: 'الفلوس ما تشتري السعادة، هذا صحيح تماماً...',
    speakerB: 'التكملة الواقعية',
    lineB: 'لكن البكاء داخل سيارة مرسيدس أريح بكثير من البكاء في الباص!',
    punchline: 'فلسفة اقتصادية بلمسة كوميدية 🚘✨',
    emoji: '🚘',
    caption: 'الفلوس والسعادة.. نظرة واقعية بابتسامة 😂✨ #طرائف',
  },
  {
    category: 'witty',
    speakerA: 'قصف جبهة ذكي',
    lineA: 'الذي يغار منك يتكلم من خلف ظهرك دائماً...',
    speakerB: 'السبب العلمي',
    lineB: 'لأنه ببساطة مكانه الطبيعي خلفك وأنت متقدم للأمام!',
    punchline: 'امشِ واثق واللي وراك خله يسولف 😎🔥',
    emoji: '👑',
    caption: 'حكمة سريعة بقصف جبهة راقي 😎🔥 #حكم #فلوستا',
  },
  {
    category: 'witty',
    speakerA: 'ملاحظة نفسية',
    lineA: 'أصعب معركة في الحياة هي لما تكون معصب جداً...',
    speakerB: 'وبنفس الوقت',
    lineB: 'اللي قدامك يضحك بطريقة تخليك تضحك غصب وتخرب الهيبة!',
    punchline: 'انهيار فوري لكل ملامح الغضب 😂💥',
    emoji: '😤',
    caption: 'لما تحاول تبقى جاد وتخربها الضحكة 😂💥 #طرائف',
  },
  {
    category: 'witty',
    speakerA: 'قاعدة ذهبية',
    lineA: 'إذا أردت أن تعرف سرعة الضوء الحقيقية...',
    speakerB: 'جرب',
    lineB: 'تفتح كيس شيبس بالليل والكل نايم، أو تحكي لصاحبك "عندي لك خبر"!',
    punchline: 'يظهر فوراً أسرع من شبكة 5G ⚡😂',
    emoji: '⚡',
    caption: 'الفيزياء الحديثة في حياتنا اليومية ⚡😂 #طرائف',
  },
  {
    category: 'witty',
    speakerA: 'صوت العقل',
    lineA: 'لا تحزن إذا أغلق الله أمامك باباً كنت تظنه خيراً...',
    speakerB: 'تذكّر',
    lineB: 'قد يكون الباقي أوسع، وأيضاً الشباك أحياناً يُفتح بالقهوة والضحك!',
    punchline: 'ابتسم.. الجاي دايماً أحلى 🌟☕',
    emoji: '🌟',
    caption: 'جرعة تفاؤل خفيفة وذكية ليومك 🌟☕ #حكم',
  },
];

// Modular Arabic scene builders so all 500 generated reels feel fresh, natural, witty & distinct
const ABU_SARHAN_SETUPS = [
  ['أبو سرحان في السوبرماركت', 'يا ابني ليش البيض صار أغلى من الذهب؟', 'المحاسب', 'يا عم أبو سرحان الدجاجة صارت تاخذ دورات تنمية بشرية!'],
  ['أم سرحان', 'أبو سرحان، الجيران سافروا تركيا.. وإحنا متى نسافر؟', 'أبو سرحان', 'افتحي المكيف على 16 وشغلي فيديو إسطنبول عالتلفزيون، توفير 100%!'],
  ['صاحب أبو سرحان', 'ليش مسمّي تلفونك "الوزير"؟', 'أبو سرحان', 'عشان لما أم سرحان تشوفه يرن تحسب إنه اجتماع طارئ وما تزعل!'],
  ['أبو سرحان عند الحلاق', 'قصّلي قصة ترجعني شباب 20 سنة يا معلم!', 'الحلاق', 'والله المقص يقص شعر يا حاج.. ما يرجّع الزمن للخلف!'],
  ['أبو سرحان في العرس', 'ليش الناس ترقص بحماس قبل العشا أكثر من بعده؟', 'صاحبه', 'عشان الجوع يولّد طاقة، وبعد المنسف الكل يدخل وضع السكون!'],
  ['سرحان', 'بابا أعطيني مصروف زيادة اليوم عندي رحلة!', 'أبو سرحان', 'أنا في عمرك كنت أروح المدرسة مشي وأرجع أساعد جدي بالزرع!'],
  ['أبو سرحان بالبنك', 'أبغى قرض أشتري فيه قهوة الصبح وأسددكم لما أربح بالمسابقة!', 'الموظف', 'حياك الله.. انتظرنا برّا عند الباب!'],
  ['أم سرحان', 'يا أبو سرحان المطر نزل ونسيت الغسيل بالسطح!', 'أبو سرحان', 'الحمد لله، يعني انغسل مرة ثانية مجاناً بدون مسحوق!'],
  ['أبو سرحان بالقهوة', 'القهوة اليوم مرة يا معلم، ما حطيت سكر؟', 'القهوجي', 'انت اللي حليت القعدة يا أبو سرحان فخففنا السكر!'],
  ['أبو سرحان في المرور', 'يا سيدي ما كنت مسرع، بس الهوا كان يدفع السيارة!', 'الشرطي', 'ومخالفة الهوا على حسابنا يا أبو سرحان تفضل!'],
  ['أبو سرحان يتعلم تطبيقات', 'حملت تطبيق توصيل وطلبلي بيتزا بالغلط مرتين!', 'أم سرحان', 'خليها.. غلطة طيبة أحسن من غسيل الصحون!'],
  ['صديق أبو سرحان', 'كيف حافظت على رشاقتك كل هالسنين؟', 'أبو سرحان', 'كل ما يجيني خاطر أركض.. أتمدد على الكنبة لين يروح الخاطر!'],
  ['أبو سرحان بالعيد', 'أول يوم عيد للقهوة، وثاني يوم للنوم، وثالث يوم للندم على الكحك!', 'أم سرحان', 'والوزن زاد 4 كيلو من نظرة بس!'],
  ['أبو سرحان يشتري بطيخ', 'لازم تطبطب على البطيخة وتسمع صداها مثل المهندس!', 'البائع', 'يا عم فتحتها وطلعت قرع.. الهندسة خانتك اليوم!'],
  ['أبو سرحان في المطار', 'ليش شنطتك وزنها 45 كيلو؟', 'أم سرحان', 'أخذت غلاية الشاي والبهارات والملوخية احتياط!'],
];

const ABU_SARHAN_PUNCHLINES = [
  'أبو سرحان ما ينهزم بنقاش أبداً 😂🔥',
  'توقيع أبو سرحان: العقل زينة والتوفير كنز 😂☕',
  'أبو سرحان عطانا خلاصة الحكمة السرحانية 🤣👏',
  'ضحكة أبو سرحان تسمعها الحارة كلها 😂🎭',
  'سوالف أبو سرحان لا تنتهي ولا تُمل 🧔✨',
  'أم سرحان ترفع القبعة من هالإقناع 😅👑',
  'تكتيك سرحاني من الدرجة الأولى 🤣⚡',
  'أبو سرحان دايماً عنده مخرج طوارئ 😂🚪',
  'على نياتكم ترزقون.. بس أبو سرحان يحسبها صح 💰🤣',
  'قعدات أبو سرحان أحلى من أي مسلسل 😂📺',
];

const COUPLES_SETUPS = [
  ['الزوجة', 'وين رايح بهاللبس الفخم؟', 'الزوج', 'بس بطلع أرمي الزبالة وأشوف الشباب دقيقتين بالشارع!'],
  ['الزوج', 'حبيبتي شفت مفاتيح السيارة؟', 'الزوجة', 'حطيتهم بمكان آمن جداً.. بس نسيت وين المكان الآمن!'],
  ['الزوجة', 'ليش ما قلتلي إن شعري متغير اليوم؟', 'الزوج بعرق بارد', 'أكيد متغير! صاير يجنن ومشرق جداً! (وهو مش فاهم شو تغير أصلاً)'],
  ['الزوج', 'خلص ما رح نطلب أكل جاهز هالأسبوع للتوفير!', 'الزوجة بعد ساعة', 'جبتلك عرض برجر 2 بسعر 1 حرام نضيعه!'],
  ['الزوجة في السيارة', 'لف يمين هنا! قصدي يسار.. لا لا ليش لفيت متأخر؟', 'الزوج', 'الجهاز GPS نفسه استقال من القيادة!'],
  ['الزوج', 'بنام بدري اليوم عندي شغل!', 'الزوجة', 'بس بقلك سالفة صارت مع خالتي قبل 3 سنين بـ 30 ثانية.. وتستمر السالفة ساعتين!'],
  ['الزوجة', 'شو رأيك نرتب البيت كله اليوم؟', 'الزوج', 'فكرة رائعة! أنا بشرف على التنفيذ من الكنبة مع كاسة شاي!'],
  ['الزوج', 'جبتلك ورد بدون مناسبة اليوم ❤️', 'الزوجة بشك', 'اعترف بسرعة.. شو سويت أو مين خبطت بالسيارة؟'],
  ['الزوجة', 'أنا بس أتفرج على الفساتين ما رح أشتري شيء!', 'الزوج', 'أشهر كذبة قبل سحب البطاقة البنكية بلحظتين!'],
  ['الزوج', 'بتابع المباراة 90 دقيقة بس بدون إزعاج!', 'الزوجة', 'طيب بس مين هذا اللي يركض؟ وليش الحكم لبس أصفر؟ وتشرح له الطبخة بنص الهجمة!'],
  ['الزوجة', 'تتذكر شو صار بمثل هذا اليوم قبل 4 سنين؟', 'الذكاء الاصطناعي', 'ذاكرة الزوجة 8 تيرابايت، وذاكرة الزوج تحتاج إعادة تشغيل كل صباح!'],
  ['الزوج', 'ليش عندك 12 وسادة عالسرير وما ننام غير على ثنتين؟', 'الزوجة', 'هذول للديكور، لا تلمسهم ولا تسند ظهرك عليهم!'],
  ['الزوجة', 'لو خيروك بيني وبين البلايستيشن؟', 'الزوج', 'انتي طبعاً! (بعدين يلعب وهي نايمة بالخفاء)'],
  ['الزوج', 'شو رح نسمي أول بيبي؟', 'الزوجة', 'المهم نخلص تجهيز الغرفة قبل ما نختلف على الاسم!'],
  ['الزوجة', 'تأخرت بالرد على رسالتي 4 دقايق كاملة!', 'الزوج', 'كنت أسوق بالزحمة وحياتك!'],
];

const COUPLES_PUNCHLINES = [
  'البيت السعيد: نصه حب ونصه نقاشات ما تخلص 😂❤️',
  'مواقف كل زوجين على كوكب الأرض بالضبط 🤣💍',
  'الزوج دايماً مسالم.. والسلامة أولاً 😅🕊️',
  'حب حقيقي مغلف بمقالب خفيفة كل يوم 😂💘',
  'الزوجة تكسب النقاش بالجولة الأولى دائماً 🏆😂',
  'توافق قلبي 100% ومناكفات 200% 😂✨',
  'منشن شريك حياتك إذا صار معكم نفس الموقف 🤣👇',
  'أحلى لحظات الزواج هي هالسوالف البسيطة 💑🔥',
  'تحية لكل زوج صابر ولكل زوجة حنونة 😂👏',
  'توقيع الحب: غداء وديكور وتسوق وضحك 🛍️❤️',
];

const DAILY_COMEDY_SETUPS = [
  ['لما تفتح الثلاجة 7 مرات بالساعة', 'نفس الجبن ونفس المربى ونفس علبة اللبن...', 'عقلك الباطن', 'يمكن ينزل أكل جديد مع التحديث الجاي!'],
  ['لما تقول لحد "ما سمعتك عيد الكلام"', 'يعيدها 3 مرات وأنت لسه ما سمعت...', 'ردة فعلك', 'تهز راسك وتقول "أها والله صادق" وتتوكل على الله!'],
  ['لما تحاول تنام بدري', 'المخ يفتح ملفات سنة 2014 وموقف محرج بالمدرسة...', 'الساعة 3 الفجر', 'تفكر لو كنت رائد فضاء كيف بتكون حياتك!'],
  ['صديقي لما يصورني', 'أنا واقف مثل عارضي الأزياء ومبتسم بثقة...', 'الصورة بالمعرض', 'طالع كأني أبحث عن شبكة في الصحراء!'],
  ['لما تدخل محل بس تتفرج', 'تطلع وإيدك فاضية وتنحرج من البائع...', 'إحساسك', 'تمشي كأنك بريء تحاول تثبت ما سرقت شيء!'],
  ['لما ترتب غرفتك أخيراً', 'الغرفة تلمع وتفتح النفس لمدة 3 ساعات...', 'تاني يوم الصبح', 'الجوارب فوق المكتب والكرسي صار دولاب ملابس!'],
  ['لما تمسح رسالة في جروب', '"تم حذف هذه الرسالة"', 'فضول أعضاء الجروب', 'كلهم يصحون من النوم يسألون: شو كان مكتوب؟'],
  ['لما تكون مستعجل وتخرج من البيت', 'تتأكد من المفاتيح والمحفظة والتلفون 4 مرات...', 'بعد ما توصل الشارع', 'تحس إنك نسيت تطفي الغاز وترجع تركض!'],
  ['أيام الامتحانات', 'تنظيف المكتب وترتيب الأقلام يصير أهم مشروع عالمي...', 'الكتاب المفتوح', 'يشتكي للذكاء الاصطناعي من هجرك الطويل!'],
  ['لما توصلك رسالة طويلة جداً', 'تقرا أول سطرين وتقول بقلب صادق...', 'ردة فعلك', 'أرد عليه بعدين.. وبعدين يصير بعد شهر!'],
  ['وقت ما الكل جادين باجتماع', 'تحاول تتماسك وتبان شخص رزين جداً...', 'صاحبك يغمز لك', 'تنهار ضحك وتصير أضحوكة القاعة!'],
  ['لما تفتح الكاميرا الأمامية بالغلط', 'تتصدم من الزاوية السفلية لوجهك...', 'ثقتك بنفسك', 'تغلق التلفون وتروح تشرب مي باردة!'],
  ['لما تحط المنبه كل 5 دقايق', '7:00، 7:05، 7:10، 7:15...', 'النتيجة النهائية', 'تطفيهم كلهم وتصحى 9:30 مفزوع!'],
  ['في الجيم أول يوم', 'تحس إنك بطل خارق وتتحمس تشيل أوزان ثقيلة...', 'تاني يوم الصبح', 'ما تقدر ترفع كاسة الشاي بإيدك!'],
  ['لما تطلب أكل أونلاين', 'تراقب خريطة المندوب أكثر من مراقبة الأسهم!', 'لما يرن الجرس', 'تفتح الباب قبل ما يرفع إيده من عالجرس!'],
];

const DAILY_COMEDY_PUNCHLINES = [
  'الواقع الكوميدي اللي نعيشه كل يوم بدون استثناء 😂⚡',
  'إذا حسيت هذا يمثلك اضغط لايك بسرعة 🤣❤️',
  'مواقف ما تصير غير معنا إحنا بالتحديد 😂👏',
  'الذكاء الاصطناعي جابها عالجرح 100% 🤖😂',
  'ضحكة سريعة تغير مود يومك للأحسن ✨😄',
  'شاركها مع صاحبك اللي يسويها دايماً 😂👇',
  'الحياة أقصر من إنك تاخذ كل شيء بجدية ☕🤣',
  'أخف ريلز كوميدي ممكن يمر عليك اليوم 🎬😂',
];

const WITTY_SETUPS = [
  ['حكمة اليوم الساخرة', 'لا تثق في شخص يقولك "عندي لك سر بس لا تقول لحد"...', 'الحقيقة', 'لأنه قبلك حكاها لـ 14 شخص بنفس المقدمة!'],
  ['فلسفة القهوة', 'القهوة ما تحل المشاكل في حياتك...', 'لكن', 'تخليك تصحصح وتواجه المصايب بتركيز عالي!'],
  ['نظرة ذكية', 'البعض يدخل حياتك مثل الواي فاي الضعيف...', 'النتيجة', 'يعلقك بالأمل وآخرتها "لا يوجد اتصال بالإنترنت"!'],
  ['قانون الكسل', 'الشغل ما يقتل أحد أبداً...', 'لكن', 'ليش ناخذ مخاطرة مالها داعي؟ ارتاح شوية!'],
  ['ذكاء اجتماعي', 'الصمت في وقت الغضب قمة القوة...', 'خصوصاً', 'لو كان اللي قدامك أطول منك بـ 20 سنتي!'],
  ['حقيقة عصرية', 'قبل الإنترنت كنا نقول الجاهل ما يعرف شيء...', 'اليوم', 'صار عنده حساب ويبث لايف ويعطي نصايح!'],
  ['رسالة للمستقبل', 'وفر طاقتك للأشياء اللي تستحق فعلاً...', 'مثل', 'الأكل، النوم، السفر، وتجنب النقاشات الفارغة!'],
  ['ميزان الحياة', 'السعادة الحقيقية هي لحظات صغيرة بسيطة...', 'أولها', 'تخلص شغلك بدري وترجع بيتك بالبجاما!'],
  ['تحليل ذكي', 'أخطر إنسان هو اللي يبتسم وقت المصيبة...', 'السبب', 'إما عنده خطة عبقرية أو فقد الأمل وارتاح!'],
  ['نصيحة ذهبية', 'عامِل الناس بمثل ما تحب أن تُعامَل...', 'إلا إذا', 'أكلوا آخر قطعة شوكولاتة من الثلاجة!'],
];

const WITTY_PUNCHLINES = [
  'كلام بالصميم مع لمسة ضحك راقية 🧠✨',
  'قصف جبهات بأسلوب مثقف وأنيق 😎🔥',
  'توقيع طرائف فلوستا الذكية ⚡👑',
  'حقيقة مرة.. لكن بنكهة كوميدية حلوة ☕😂',
  'احفظها عندك لوقت الحاجة 📌✨',
];

const SAMPLE_AI_COMMENTS = [
  'ههههههه والله جبتها بالصميم 😂🔥',
  'أبو سرحان أسطورة الكوميديا والله 🤣',
  'موقف حقيقي 100% صار معنا امبارح 😂❤️',
  'ذكاء اصطناعي فنان يفهم نفسياتنا 👏😂',
  'منشن للربع لازم يشوفون هذا 😂👇',
  'والله ضحكت من قلبي الله يسعدكم 🤣✨',
  'الريلزات الخفيفة هذي إدمان بصراحة 🔥😍',
  'تم الحفظ والمشاركة بالستوري 😂📌',
];

const AI_EMOJIS_BY_CATEGORY: Record<AiReelCategory, string[]> = {
  abu_sarhan: ['🧔', '☕', '😂', '🫖', '🚗', '📺', '🍖', '🎭'],
  couples: ['💑', '💍', '🍲', '🛍️', '💘', '😂', '❄️', '💄'],
  comedy: ['🤣', '⏰', '💸', '🔋', '🍟', '📞', '✈️', '😅'],
  witty: ['✨', '🧠', '😎', '👑', '⚡', '☕', '🔥', '🌟'],
};

let cached500Reels: PostItem[] | null = null;

function buildSampleComments(reelIndex: number, nowBase: number): Record<string, PostComment> {
  const c1 = SAMPLE_AI_COMMENTS[reelIndex % SAMPLE_AI_COMMENTS.length];
  const c2 = SAMPLE_AI_COMMENTS[(reelIndex + 3) % SAMPLE_AI_COMMENTS.length];
  const creators = Object.values(AI_REEL_CREATORS);
  const u1 = creators[reelIndex % creators.length];
  const u2 = creators[(reelIndex + 2) % creators.length];
  return {
    [`c_ai_${reelIndex}_1`]: {
      id: `c_ai_${reelIndex}_1`,
      userId: u1.id,
      text: c1,
      createdAt: nowBase - ((reelIndex % 60) + 1) * 60_000,
    },
    [`c_ai_${reelIndex}_2`]: {
      id: `c_ai_${reelIndex}_2`,
      userId: u2.id,
      text: c2,
      createdAt: nowBase - ((reelIndex % 30) + 1) * 30_000,
    },
  };
}

/**
 * Deterministically builds 500 ultra-lightweight AI comedy reels covering:
 * - Abu Sarhan skits (أبو سرحان)
 * - Husband & Wife comedy (مواقف زوجية)
 * - Daily funny POVs (مواقف مضحكة)
 * - Witty humor & sarcastic wisdom (طرائف وحكم)
 */
export function getAiComedyReelsCatalog(): PostItem[] {
  if (cached500Reels) return cached500Reels;

  const reels: PostItem[] = [];
  const baseTs = 1765600000000;
  const totalCount = 500;

  // Category distribution for 500 items:
  // ~150 Abu Sarhan, ~150 Couples, ~120 Daily Comedy, ~80 Witty
  const categoryCycle: AiReelCategory[] = [
    'abu_sarhan',
    'couples',
    'comedy',
    'abu_sarhan',
    'couples',
    'witty',
    'abu_sarhan',
    'couples',
    'comedy',
    'witty',
  ];

  const abuContexts = [
    'في ديوانية الحارة',
    'عند باب البيت',
    'في السوق الشعبي',
    'وقت الفطور الصباحي',
    'بنص السهرة',
    'على تطبيق المراسلة',
    'بعد العزيمة الكبيرة',
    'في محطة القهوة',
    'أمام الجيران',
    'في إجازة نهاية الأسبوع',
  ];
  const couplesContexts = [
    'يوم الجمعة',
    'بعد التسوق',
    'أول الشهر',
    'الساعة 12 بالليل',
    'في الطريق للزيارة',
    'قدام التلفزيون',
    'وقت تحضير الغداء',
    'في الصالون',
    'بمناسبة عيد الزواج',
    'صباح يوم الشغل',
  ];
  const comedyContexts = [
    'يوم الأحد الصبح',
    'قبل الإجازة بساعة',
    'وسط الزحمة',
    'مع شلة الأصدقاء',
    'في البيت وحدك',
    'أمام الثلاجة',
    'بعد الدايت بيوم',
    'قبل النوم بدقيقة',
  ];
  const wittyContexts = [
    'تأمل مسائي',
    'خلاصة التجربة',
    'نظرة ذكية',
    'حقيقة رقمية',
    'نصيحة ساخرة',
    'فلسفة بسيطة',
    'درس سريع',
    'معلومة خفيفة',
  ];

  let curatedIdx = 0;

  for (let i = 0; i < totalCount; i += 1) {
    const id = `ai_reel_${String(i + 1).padStart(3, '0')}`;
    const likesBase = 18400 + ((i * 1973) % 78500);
    const viewsBase = likesBase * 4 + ((i * 3571) % 65000);
    const sharesBase = 240 + ((i * 137) % 3400);
    const createdAt = baseTs - i * 420_000;

    if (curatedIdx < CURATED_SCRIPTS.length && i < CURATED_SCRIPTS.length) {
      const s = CURATED_SCRIPTS[curatedIdx++];
      const meta = AI_CATEGORY_META[s.category];
      const grads = AI_REEL_GRADIENTS[s.category];
      reels.push({
        id,
        userId: s.creatorId || meta.creatorId,
        type: 'reel',
        mediaUrl: '',
        mediaType: 'ai_reel',
        caption: s.caption,
        isAiCatalog: true,
        aiReel: {
          category: s.category,
          categoryAr: meta.ar,
          categoryEn: meta.en,
          speakerA: s.speakerA,
          lineA: s.lineA,
          speakerB: s.speakerB,
          lineB: s.lineB,
          punchline: s.punchline,
          emoji: s.emoji,
          gradient: grads[i % grads.length],
          audioMood: meta.mood,
          isAiGenerated: true,
        },
        likes: {},
        baseLikesCount: likesBase,
        comments: buildSampleComments(i, createdAt),
        sharesCount: sharesBase,
        viewsCount: viewsBase,
        autoBoosted: true,
        createdAt,
      });
      continue;
    }

    const cat = categoryCycle[i % categoryCycle.length];
    const meta = AI_CATEGORY_META[cat];
    const grads = AI_REEL_GRADIENTS[cat];
    const emojis = AI_EMOJIS_BY_CATEGORY[cat];
    const emoji = emojis[i % emojis.length];
    const episodeNum = Math.floor(i / categoryCycle.length) + 1;

    let speakerA = '';
    let lineA = '';
    let speakerB = '';
    let lineB = '';
    let punchline = '';
    let caption = '';
    let creatorId = meta.creatorId;

    if (cat === 'abu_sarhan') {
      const setup = ABU_SARHAN_SETUPS[i % ABU_SARHAN_SETUPS.length];
      const ctx = abuContexts[(i * 3) % abuContexts.length];
      const punch = ABU_SARHAN_PUNCHLINES[(i * 7) % ABU_SARHAN_PUNCHLINES.length];
      speakerA = `${setup[0]} · ${ctx}`;
      lineA = setup[1];
      speakerB = setup[2];
      lineB = setup[3];
      punchline = punch;
      caption = `${setup[0]} (${ctx}) — حلقة #${episodeNum} من سوالف الذكاء الاصطناعي ${emoji} #ابو_سرحان #ضحك`;
      if (i % 5 === 0) creatorId = 'ai_creator_diwaniya';
    } else if (cat === 'couples') {
      const setup = COUPLES_SETUPS[i % COUPLES_SETUPS.length];
      const ctx = couplesContexts[(i * 5) % couplesContexts.length];
      const punch = COUPLES_PUNCHLINES[(i * 3) % COUPLES_PUNCHLINES.length];
      speakerA = `${setup[0]} · ${ctx}`;
      lineA = setup[1];
      speakerB = setup[2];
      lineB = setup[3];
      punchline = punch;
      caption = `يوميات زوجين (${ctx}) — موقف #${episodeNum} بالذكاء الاصطناعي ${emoji} #مواقف_زوجية #زوجين`;
    } else if (cat === 'comedy') {
      const setup = DAILY_COMEDY_SETUPS[i % DAILY_COMEDY_SETUPS.length];
      const ctx = comedyContexts[(i * 3) % comedyContexts.length];
      const punch = DAILY_COMEDY_PUNCHLINES[(i * 5) % DAILY_COMEDY_PUNCHLINES.length];
      speakerA = `${setup[0]} · ${ctx}`;
      lineA = setup[1];
      speakerB = setup[2];
      lineB = setup[3];
      punchline = punch;
      caption = `${setup[0]} — كوميديا سريعة #${episodeNum} ${emoji} #مضحك #فلوستا`;
      if (i % 4 === 0) creatorId = 'ai_creator_diwaniya';
    } else {
      const setup = WITTY_SETUPS[i % WITTY_SETUPS.length];
      const ctx = wittyContexts[(i * 3) % wittyContexts.length];
      const punch = WITTY_PUNCHLINES[(i * 7) % WITTY_PUNCHLINES.length];
      speakerA = `${setup[0]} · ${ctx}`;
      lineA = setup[1];
      speakerB = setup[2];
      lineB = setup[3];
      punchline = punch;
      caption = `${setup[0]} (${ctx}) — #${episodeNum} ${emoji} #طرائف #حكم`;
    }

    reels.push({
      id,
      userId: creatorId,
      type: 'reel',
      mediaUrl: '',
      mediaType: 'ai_reel',
      caption,
      isAiCatalog: true,
      aiReel: {
        category: cat,
        categoryAr: meta.ar,
        categoryEn: meta.en,
        speakerA,
        lineA,
        speakerB,
        lineB,
        punchline,
        emoji,
        gradient: grads[i % grads.length],
        audioMood: meta.mood,
        isAiGenerated: true,
      },
      likes: {},
      baseLikesCount: likesBase,
      comments: buildSampleComments(i, createdAt),
      sharesCount: sharesBase,
      viewsCount: viewsBase,
      autoBoosted: true,
      createdAt,
    });
  }

  cached500Reels = reels;
  return reels;
}

// =========================================================================
// Lightweight Web Audio Comedy Pulse (0 KB media payload, respects mute/pause)
// =========================================================================
class AiReelGrooveEngine {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private step = 0;

  start(mood: AiReelMood) {
    this.stop();
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
      const scaleByMood: Record<AiReelMood, number[]> = {
        upbeat: [261.63, 329.63, 392.0, 523.25, 392.0, 329.63],
        sarcastic: [220.0, 261.63, 293.66, 329.63, 261.63, 196.0],
        chill: [246.94, 293.66, 369.99, 440.0, 369.99, 293.66],
        dramatic: [196.0, 233.08, 293.66, 392.0, 293.66, 233.08],
      };
      const notes = scaleByMood[mood] || scaleByMood.upbeat;
      const intervalMs = mood === 'upbeat' ? 320 : mood === 'sarcastic' ? 380 : 450;

      const triggerNote = () => {
        if (!this.ctx || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const freq = notes[this.step % notes.length];
        this.step += 1;

        osc.type = mood === 'chill' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.032, now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      };

      triggerNote();
      this.timer = window.setInterval(triggerNote, intervalMs);
    } catch {
      // Browser autoplay restriction ignored gracefully
    }
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const aiReelAudioEngine = new AiReelGrooveEngine();
