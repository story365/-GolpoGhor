import React from 'react';
import { ArrowLeft, BookOpen, FileText, Mail, MessageSquare, ShieldCheck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { isSafeHttpUrl } from '../../utils/storyUtils';

export type InfoPageKey = 'about' | 'contact' | 'privacy' | 'terms';

const PAGE_LINKS: { key: InfoPageKey; label: string }[] = [
  { key: 'about', label: 'আমাদের সম্পর্কে' },
  { key: 'contact', label: 'যোগাযোগ' },
  { key: 'privacy', label: 'গোপনীয়তা নীতি' },
  { key: 'terms', label: 'ব্যবহারের শর্তাবলি' },
];

export const InfoPageView: React.FC<{ page: InfoPageKey }> = ({ page }) => {
  const { settings, navigate, goBack, openSupportModal } = useApp();

  const contactEmail = (settings.contactEmail || '').trim();
  const validSocials = Object.entries(settings.socialLinks || {}).filter(([, url]) =>
    isSafeHttpUrl(url)
  );

  const meta: Record<InfoPageKey, { eyebrow: string; title: string; icon: React.ReactNode }> = {
    about: {
      eyebrow: 'About Us · পরিচিতি',
      title: 'আমাদের সম্পর্কে (About GolpoGhor)',
      icon: <BookOpen className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />,
    },
    contact: {
      eyebrow: 'Contact Us · সহায়তা',
      title: 'যোগাযোগ করুন (Contact Us)',
      icon: <Mail className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />,
    },
    privacy: {
      eyebrow: 'Privacy Policy · নীতিমালা',
      title: 'গোপনীয়তা নীতি (Privacy Policy)',
      icon: <ShieldCheck className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />,
    },
    terms: {
      eyebrow: 'Terms & Conditions · শর্তাবলি',
      title: 'ব্যবহারের শর্তাবলি (Terms of Service)',
      icon: <FileText className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />,
    },
  };

  const current = meta[page];

  return (
    <article className="max-w-4xl mx-auto space-y-6 pb-12">
      <button
        type="button"
        onClick={() => goBack('home')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        ফিরে যান
      </button>

      <header className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-8 space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--gg-gold)]">
          {current.icon}
          <span>{current.eyebrow}</span>
        </div>
        <h1 className="font-literary text-2xl md:text-3xl font-bold text-[var(--gg-ink)]">
          {current.title}
        </h1>
        <p className="text-xs text-[var(--gg-muted)]">
          সর্বশেষ হালনাগাদ: ২০২৬ · গল্পঘর — GolpoGhor
        </p>
      </header>

      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-8 space-y-6 text-sm md:text-[15px] leading-relaxed text-[var(--gg-ink-soft)]">
        {page === 'about' && (
          <>
            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">আমাদের লক্ষ্য (Our Mission)</h2>
              <p>
                <strong>গল্পঘর (GolpoGhor)</strong> হলো বাংলা ও বহুভাষিক গল্প, উপন্যাস, কবিতা ও ধারাবাহিক সিরিজ পড়া এবং প্রকাশ করার একটি আধুনিক ডিজিটাল প্ল্যাটফর্ম। আমাদের লক্ষ্য পাঠক ও লেখকদের জন্য একটি নিরাপদ, পরিচ্ছন্ন এবং সহজবোধ্য সাহিত্যিক পরিবেশ তৈরি করা—যেখানে যেকোনো লেখক নিজের মৌলিক লেখা প্রকাশ করে পাঠকদের সাথে সরাসরি যুক্ত হতে পারেন।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">গল্পঘরে যা থাকছে (What We Offer)</h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li><strong>পাঠকদের জন্য:</strong> লাইট, সেপিয়া ও ডার্ক রিডিং মোড, অফলাইন সংরক্ষণ, বুকমার্ক, ধারাবাহিক পর্ব পড়া এবং লেখকদের অনুসরণ করার সুবিধা।</li>
                <li><strong>লেখকদের জন্য:</strong> নিজস্ব রাইটার স্টুডিও, ধারাবাহিক সিরিজ ও পেইড সিরিজ পরিচালনা, পাঠকদের রিভিউ-মন্তব্য এবং ভেরিফায়েড লেখক ব্যাজ।</li>
                <li><strong>কমিউনিটি:</strong> সাহিত্যপ্রেমীদের মধ্যে সরাসরি আলোচনা, মতামত বিনিময় ও নিরাপদ রিপোর্টিং ব্যবস্থা।</li>
              </ul>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">পরিচালনা ও মান নিয়ন্ত্রণ</h2>
              <p>
                গল্পঘর মৌলিকতা ও কপিরাইটকে সর্বোচ্চ গুরুত্ব দেয়। প্রকাশিত লেখাগুলোর মান বজায় রাখতে এবং কপি-মুক্ত সাহিত্য নিশ্চিত করতে আমাদের অ্যাডমিন ও মডারেশন টিম নিয়মিত পর্যালোচনা পরিচালনা করে।
              </p>
              <p className="text-xs text-[var(--gg-muted)] pt-1">
                প্ল্যাটফর্ম ডেভেলপমেন্ট: <strong>MD SAMIUL ISLAM SHAON</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('discover')}
                className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold hover:opacity-90"
              >
                গল্প খুঁজুন
              </button>
              <button
                type="button"
                onClick={() => navigate('studio')}
                className="px-4 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink)] text-sm font-semibold hover:border-[var(--gg-brand)]"
              >
                লেখা শুরু করুন
              </button>
            </div>
          </>
        )}

        {page === 'contact' && (
          <>
            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">আমাদের সাথে যোগাযোগ করুন</h2>
              <p>
                গল্পঘর সম্পর্কিত যেকোনো প্রশ্ন, কারিগরি সহায়তা, কপিরাইট/DMCA অভিযোগ, লেখক ভেরিফিকেশন, পেমেন্ট অথবা বিজ্ঞাপন-সংক্রান্ত অনুসন্ধানের জন্য আমাদের সাথে নিচের যেকোনো মাধ্যমে যোগাযোগ করতে পারেন। আমরা সাধারণত ২৪–৪৮ ঘণ্টার মধ্যে উত্তর দেওয়ার চেষ্টা করি।
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-2">
                <p className="font-semibold text-[var(--gg-ink)]">অ্যাপের সাপোর্ট টিম</p>
                <p className="text-xs text-[var(--gg-muted)]">
                  লগইন করে বা সরাসরি সাপোর্ট ফর্মের মাধ্যমে বার্তা পাঠাতে পারেন।
                </p>
                <button
                  type="button"
                  onClick={openSupportModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  সাপোর্ট মেসেজ পাঠান
                </button>
              </div>

              <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-2">
                <p className="font-semibold text-[var(--gg-ink)]">ইমেইল ও সামাজিক মাধ্যম</p>
                {contactEmail ? (
                  <p className="text-sm">
                    <a
                      href={`mailto:${contactEmail}`}
                      className="text-[var(--gg-brand)] font-semibold hover:underline break-all"
                    >
                      {contactEmail}
                    </a>
                  </p>
                ) : (
                  <p className="text-xs text-[var(--gg-muted)]">
                    সরাসরি যোগাযোগের জন্য পাশের <strong>সাপোর্ট মেসেজ পাঠান</strong> বাটন ব্যবহার করুন।
                  </p>
                )}
                {validSocials.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {validSocials.map(([key, url]) => (
                      <a
                        key={key}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-[var(--gg-line)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] capitalize"
                      >
                        {key}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[var(--gg-muted)]">
              <p className="font-semibold text-[var(--gg-ink-soft)]">কপিরাইট বা আপত্তিকর কনটেন্ট রিপোর্ট</p>
              <p>
                কোনো গল্প, মন্তব্য বা পোস্ট আপনার কপিরাইট লঙ্ঘন করলে অথবা নীতিমালাবিরোধী হলে সংশ্লিষ্ট পেইজের রিপোর্ট বাটন ব্যবহার করুন অথবা সাপোর্ট টিমকে গল্পের নাম ও লিংকসহ জানান।
              </p>
            </div>
          </>
        )}

        {page === 'privacy' && (
          <>
            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">১. আমরা কী তথ্য সংগ্রহ করি (Information We Collect)</h2>
              <p>
                গল্পঘর ব্যবহারের সময় আপনি স্বেচ্ছায় যেসব তথ্য প্রদান করেন—যেমন অ্যাকাউন্ট তৈরি করার সময় নাম, ইমেইল ঠিকানা, প্রোফাইল বিবরণ, প্রকাশিত গল্প, মন্তব্য, বুকমার্ক ও সাপোর্ট বার্তা—সেগুলো নিরাপদে সংরক্ষণ করা হয়। এছাড়া পাঠকের পড়ার অগ্রগতি, থিম পছন্দ এবং অফলাইন সংরক্ষিত গল্প আপনার ব্রাউজারের Local Storage-এ রাখা হয়।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">২. কুকিজ ও অ্যানালিটিক্স (Cookies & Analytics)</h2>
              <p>
                সাইটের কার্যকারিতা, নিরাপত্তা ও পাঠকের অভিজ্ঞতা উন্নত করতে গল্পঘর Firebase (Authentication ও Cloud Firestore) এবং Google Analytics ব্যবহার করে। এসব সেবা ডিভাইসের ধরন, ব্রাউজার ও সাধারণ ব্যবহার-পরিসংখ্যানের মতো প্রযুক্তিগত তথ্য প্রক্রিয়াজাত করতে পারে।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৩. বিজ্ঞাপন ও Google AdSense কুকি নীতি (Advertising & Cookies)</h2>
              <p>
                ভবিষ্যতে ও বর্তমানে প্ল্যাটফর্ম পরিচালনার জন্য গল্পঘরে Google AdSense এবং/অথবা অনুমোদিত তৃতীয় পক্ষের বিজ্ঞাপন দেখানো হতে পারে। Google সহ তৃতীয় পক্ষের ভেন্ডররা আপনার পূর্ববর্তী ভিজিটের ভিত্তিতে প্রাসঙ্গিক বিজ্ঞাপন দেখাতে কুকিজ (যেমন DoubleClick cookie) ব্যবহার করে।
              </p>
              <p>
                আপনি চাইলে{' '}
                <a
                  href="https://adssettings.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--gg-brand)] font-semibold hover:underline"
                >
                  Google Ads Settings
                </a>{' '}
                পেইজে গিয়ে ব্যক্তিগতকৃত বিজ্ঞাপন (Personalized Ads) বন্ধ করতে পারেন অথবা আপনার ব্রাউজার সেটিংস থেকে কুকিজ নিয়ন্ত্রণ/মুছে ফেলতে পারেন।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৪. তথ্যের নিরাপত্তা ও ব্যবহারকারীর অধিকার</h2>
              <p>
                আমরা আপনার ব্যক্তিগত তথ্য কোনো তৃতীয় পক্ষের কাছে বিক্রি করি না। আপনি যেকোনো সময় আপনার অ্যাকাউন্টের তথ্য হালনাগাদ করতে পারেন কিংবা অ্যাকাউন্ট ও সংরক্ষিত তথ্য মুছে ফেলার অনুরোধ জানাতে আমাদের{' '}
                <button
                  type="button"
                  onClick={() => navigate('contact')}
                  className="text-[var(--gg-brand)] font-semibold hover:underline"
                >
                  যোগাযোগ পেইজের
                </button>{' '}
                মাধ্যমে অনুরোধ পাঠাতে পারেন।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৫. শিশুদের গোপনীয়তা (Children’s Privacy)</h2>
              <p>
                গল্পঘর সচেতনভাবে ১৩ বছরের কম বয়সী শিশুদের কাছ থেকে ব্যক্তিগত তথ্য সংগ্রহ করে না। যদি কোনো অভিভাবক মনে করেন তার সন্তান আমাদের কাছে ব্যক্তিগত তথ্য প্রদান করেছে, তাহলে আমাদের সাথে যোগাযোগ করলে আমরা দ্রুত তা সরিয়ে নেব।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৬. নীতিমালায় পরিবর্তন</h2>
              <p>
                সময়োপযোগী প্রয়োজনে এই গোপনীয়তা নীতি হালনাগাদ হতে পারে। যেকোনো পরিবর্তন এই পেইজে প্রকাশিত হবে।{contactEmail ? ` প্রশ্ন থাকলে ${contactEmail} ঠিকানায় ইমেইল করুন।` : ''}
              </p>
            </div>
          </>
        )}

        {page === 'terms' && (
          <>
            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">১. শর্তাবলির সম্মতি (Acceptance of Terms)</h2>
              <p>
                গল্পঘর (GolpoGhor) ওয়েবসাইট বা ইনস্টলকৃত অ্যাপ ব্যবহার করার মাধ্যমে আপনি এই ব্যবহারের শর্তাবলি এবং আমাদের গোপনীয়তা নীতিতে সম্মত হচ্ছেন।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">২. মৌলিক লেখা ও কপিরাইট (Content & Copyright)</h2>
              <p>
                গল্পঘরে প্রকাশিত প্রতিটি লেখার মূল স্বত্বাধিকার সংশ্লিষ্ট লেখকের। লেখকরা কেবল নিজের মৌলিক লেখা অথবা বৈধ অনুমতিপ্রাপ্ত লেখা প্রকাশ করতে পারবেন। অন্যের লেখা অনুমতি ছাড়া কপি করে প্রকাশ করা (Plagiarism) সম্পূর্ণ নিষিদ্ধ—অভিযোগ প্রমাণিত হলে লেখা সরিয়ে নেওয়া হবে এবং প্রয়োজনে অ্যাকাউন্ট স্থগিত করা হতে পারে।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৩. কমিউনিটি আচরণবিধি (User Conduct)</h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>ঘৃণামূলক, অশ্লীল, মানহানিকর, সহিংসতায় উসকানিমূলক বা বেআইনি কনটেন্ট প্রকাশ করা যাবে না।</li>
                <li>স্প্যামিং, ফেক অ্যাকাউন্ট, প্রতারণামূলক লিংক অথবা বিজ্ঞাপনে অবৈধ/অটো-ক্লিক করার চেষ্টা কঠোরভাবে নিষিদ্ধ।</li>
                <li>অন্য ব্যবহারকারী বা লেখকের প্রতি সম্মানজনক ভাষা ব্যবহার করতে হবে।</li>
              </ul>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৪. প্রিমিয়াম, পেইড সিরিজ ও লেখক আয়</h2>
              <p>
                পেইড সিরিজ বা প্রিমিয়াম সদস্যপদের মূল্য, যাচাইকরণ এবং লেখকের উইথড্রয়াল অনুরোধ প্ল্যাটফর্মের নির্ধারিত নীতিমালা অনুযায়ী অ্যাডমিন পর্যালোচনার পর সম্পন্ন হয়। প্রতারণামূলক লেনদেন বা নীতিমালা লঙ্ঘন হলে সংশ্লিষ্ট সুবিধা/উইথড্রয়াল স্থগিত রাখা হতে পারে।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৫. মডারেশন ও দায়মুক্তি</h2>
              <p>
                প্ল্যাটফর্মের নিরাপত্তা ও মান রক্ষার্থে গল্পঘর যেকোনো আপত্তিকর লেখা, মন্তব্য বা অ্যাকাউন্ট পর্যালোচনা, গোপন বা স্থগিত করার অধিকার সংরক্ষণ করে। লেখকদের প্রকাশিত ব্যক্তিগত মতামতের দায়ভার সংশ্লিষ্ট লেখকের উপর বর্তাবে।
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="font-literary text-xl font-bold text-[var(--gg-ink)]">৬. যোগাযোগ ও শর্ত পরিবর্তন</h2>
              <p>
                সময়ের সাথে এই শর্তাবলি পরিমার্জিত হতে পারে। শর্তাবলি সম্পর্কে কোনো প্রশ্ন থাকলে{' '}
                <button
                  type="button"
                  onClick={() => navigate('contact')}
                  className="text-[var(--gg-brand)] font-semibold hover:underline"
                >
                  যোগাযোগ পেইজ
                </button>{' '}
                থেকে আমাদের সাথে যোগাযোগ করুন।
              </p>
            </div>
          </>
        )}
      </section>

      <nav
        aria-label="Legal and info pages"
        className="flex flex-wrap items-center gap-2 pt-2"
      >
        {PAGE_LINKS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => navigate(item.key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
              page === item.key
                ? 'border-[var(--gg-brand)] bg-[var(--gg-brand)] text-white'
                : 'border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </article>
  );
};
