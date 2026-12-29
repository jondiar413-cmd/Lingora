# راهنمای استقرار LINGORA روی هاستینگ (گام‌به‌گام)

این سند مسیر کامل راه‌اندازی نسخهٔ تولیدی (Production) را توضیح می‌دهد:
API با NestJS روی پورت 3000 (پیشوند `/api/v1`)، پنل مدیریت CMS با Next.js
روی پورت 3001، اپ موبایل Expo، پایگاه‌دادهٔ PostgreSQL، صف BullMQ روی
Redis و هوش مصنوعی bynara/NaraRouter.

مرجع همهٔ متغیرهای محیطی: [env-matrix.md](env-matrix.md) — قبل از شروع،
بخش «حداقل مجموعهٔ تولیدی» آن را بخوانید.

> **قانون طلایی امنیت:** کلید هوش مصنوعی (`AI_API_KEY`) و بقیهٔ رمزها فقط
> در مدیر رمز (Secret Manager) هاستینگ یا فایل `infra/.env.production`
> روی خودِ سرور (با دسترسی 600) قرار می‌گیرند و **خودِ صاحب حساب** آن‌ها
> را مستقیم در داشبورد هاستینگ وارد می‌کند. کلید هرگز نباید در چت، گیت،
> اپ موبایل یا CMS قرار بگیرد. کلیدی که یک‌بار در چت به اشتراک گذاشته
> شده بود، قبلاً چرخانده (Rotate) شده است؛ کلید جدید را فقط در مدیر رمز
> وارد کنید و همین رویه را نگه دارید.

## ۱) انتخاب روش هاستینگ

سه مسیر واقعی وجود دارد. **پیشنهاد ما برای شروع، مسیر اول است** (ساده‌ترین
و ارزان‌ترین از نظر مدیریت)، مگر اینکه از اول مقیاس یا تیم عملیات داشته
باشید.

### مسیر پیشنهادی: یک سرور مجازی (VPS) + Docker Compose تولیدی + Caddy

همه‌چیز (API، CMS، Worker، PostgreSQL، Redis و پروکسی معکوس Caddy برای
TLS خودکار) روی یک سرور با
[`infra/docker-compose.prod.yml`](../infra/docker-compose.prod.yml) اجرا
می‌شود. فقط پورت‌های 80 و 443 (و SSH روی 22) به اینترنت بازند؛ دیتابیس و
Redis فقط داخل شبکهٔ داخلی Docker دیده می‌شوند.

### گزینهٔ دوم: VPS برای اپ + دیتابیس/Redis مدیریت‌شده (Managed)

API/CMS/Worker روی VPS، اما PostgreSQL و Redis را از سرویس مدیریت‌شدهٔ
ارائه‌دهنده می‌گیرید (بکاپ خودکار، به‌روزرسانی و دسترس‌پذیری بالاتر).
`DATABASE_URL` و `REDIS_URL` را از داشبورد همان سرویس می‌گیرید.

### گزینهٔ سوم: PaaS کاملاً مدیریت‌شده

هر سرویس (API، CMS، Worker، Postgres، Redis) روی پلتفرم PaaS به‌صورت
جداگانه تعریف می‌شود؛ TLS، مقیاس‌پذیری و دیپلوی خودکار با پلتفرم است،
اما کنترل کمتر و وابستگی به پلتفرم بیشتر است. در این مسیر، متغیرها را در
داشبورد PaaS ست می‌کنید و فایل `infra/.env.production` لازم نیست.

### جدول تصمیم

| معیار | ۱) VPS + Compose + Caddy (پیشنهادی) | ۲) VPS + DB/Redis مدیریت‌شده | ۳) PaaS کامل |
|---|---|---|---|
| سادگی راه‌اندازی | زیاد — یک سرور، یک دستور | متوسط — دو داشبورد | زیاد در شروع، پیچیده‌تر با رشد سرویس‌ها |
| هزینهٔ اصلی | فقط اجارهٔ VPS + دامنه | VPS + هزینهٔ ماهانهٔ DB و Redis مدیریت‌شده | هزینهٔ هر سرویس جداگانه (اپ، Worker، DB، Redis، پهنای باند) |
| بکاپ دیتابیس | خودتان (اسکریپت + کرون، بخش ۹) | خودکار توسط ارائه‌دهنده | خودکار توسط پلتفرم |
| TLS/HTTPS | Caddy خودکار (Let's Encrypt) | Caddy برای اپ؛ اتصال DB با TLS ارائه‌دهنده | خودکار توسط پلتفرم |
| مقیاس‌پذیری | عمودی (سرور بزرگ‌تر) | اپ عمودی، DB مستقل | افقی و خودکارتر |
| نیاز به حساب/پرداخت | حساب VPS + دامنه — نیازمند روش پرداخت معتبر نزد ارائه‌دهنده | حساب VPS + حساب سرویس مدیریت‌شده | حساب PaaS — معمولاً نیازمند کارت/روش پرداخت بین‌المللی |
| مناسب برای | راه‌اندازی اولیه و MVP | وقتی دادهٔ کاربران واقعی و مهم شد | وقتی تیم نمی‌خواهد سرور نگه دارد |

> در این سند هیچ قیمتی حدس زده نشده است؛ قیمت‌ها را هنگام خرید از صفحهٔ
> رسمی ارائه‌دهنده بررسی کنید. همهٔ مسیرها نیازمند ساخت حساب و پرداخت
> نزد ارائه‌دهنده‌اند و ممکن است روش پرداخت خاصی (مثلاً کارت بین‌المللی)
> لازم باشد — قبل از شروع، این موضوع را قطعی کنید.

در ادامه، مراحل مسیر اول را کامل می‌رویم و تفاوت‌های مسیر دوم و سوم را
در همان گام‌ها مشخص می‌کنیم.

## ۲) پیش‌نیازها

- یک دامنه (مثلاً `example.com`) با دسترسی به تنظیمات DNS آن.
- حساب VPS (مسیر ۱ و ۲) یا PaaS (مسیر ۳) + روش پرداخت.
- کلید SSH روی کامپیوتر خودتان (`ssh-keygen -t ed25519`)؛ ورود با رمز عبور
  به سرور را بعداً می‌بندیم.
- کلید API هوش مصنوعی bynara در دسترس صاحب حساب (در Secure Vault) تا
  خودش در داشبورد/سرور واردش کند.
- دسترسی به ریپوی گیت پروژه.

## ۳) ساخت سرور و تنظیم DNS

1. یک VPS با سیستم‌عامل Ubuntu LTS بسازید. برای شروع، حداقل حدود
   2 گیگابایت RAM و 2 هسته پیشنهاد می‌شود (Postgres + Redis + API + CMS +
   Worker روی یک ماشین‌اند)؛ اگر CMS کند بود یا بیلدها سنگین شدند، سرور
   را بزرگ‌تر کنید. کلید SSH خود را هنگام ساخت اضافه کنید.
2. در DNS دامنه، دو رکورد A بسازید (IP سرور را جایگزین کنید):
   - `api.example.com` ← IP سرور (API)
   - `cms.example.com` ← IP سرور (پنل مدیریت)
3. صبر کنید DNS منتشر شود؛ بررسی:
   `dig +short api.example.com` باید IP سرور را برگرداند. Caddy برای صدور
   گواهی TLS به درست بودن DNS نیاز دارد.
4. (مسیر ۲) در داشبورد ارائه‌دهنده، PostgreSQL و Redis مدیریت‌شده بسازید،
   دسترسی شبکه را فقط به IP سرور خودتان محدود کنید و رشته‌های اتصال
   (`DATABASE_URL` و `REDIS_URL`) را از داشبورد بردارید. اگر ارائه‌دهنده
   TLS می‌خواهد، `?sslmode=require` را به `DATABASE_URL` اضافه کنید و
   برای Redis از `rediss://` استفاده کنید.

## ۴) آماده‌سازی سرور

با SSH وارد شوید و این‌ها را انجام دهید:

```bash
# به‌روزرسانی سیستم
sudo apt update && sudo apt upgrade -y

# نصب Docker و افزونهٔ Compose (از مخزن رسمی Docker)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # سپس یک‌بار خارج و دوباره وارد شوید
docker --version && docker compose version

# فایروال: فقط SSH و وب باز باشد
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

نکته‌ها:

- پورت‌های 3000 (API)، 3001 (CMS)، 5432 (Postgres) و 6379 (Redis) **نباید**
  از اینترنت قابل دسترس باشند؛ در Compose تولیدی فقط Caddy به بیرون وصل
  است و بقیه داخلی‌اند. با `sudo ss -tlnp` بررسی کنید چیزی اضافه باز
  نباشد.
- ورود SSH با رمز عبور را در `/etc/ssh/sshd_config` ببندید
  (`PasswordAuthentication no`) و فقط با کلید وارد شوید. قبل از بستن،
  ورود با کلید را در یک ترمینال دوم تست کنید تا بیرون نمانید.
- ساعت سرور و به‌روزرسانی‌های امنیتی خودکار را فعال کنید
  (`sudo apt install unattended-upgrades`).

## ۵) کلون ریپو و ساخت فایل محیط تولیدی

```bash
git clone <آدرس-ریپو> lingora
cd lingora
cp infra/.env.production.example infra/.env.production
chmod 600 infra/.env.production
```

سپس `infra/.env.production` را با ویرایشگر روی خودِ سرور باز کنید و طبق
[env-matrix.md](env-matrix.md) پر کنید. حداقل این‌ها لازم‌اند:

```text
DOMAIN=example.com
ACME_EMAIL=<ایمیل مدیر برای اطلاع‌رسانی گواهی TLS>
NEXT_PUBLIC_API_URL=https://api.example.com
CORS_ORIGINS=https://cms.example.com
POSTGRES_USER=lingora
POSTGRES_PASSWORD=<خروجی openssl rand -hex 32>
POSTGRES_DB=lingora
REDIS_PASSWORD=<خروجی جدا openssl rand -hex 32>
JWT_ACCESS_SECRET=<خروجی openssl rand -base64 48>
JWT_REFRESH_SECRET=<خروجی جدا و متفاوتِ openssl rand -base64 48>
METRICS_TOKEN=<خروجی openssl rand -base64 32>
AI_PROVIDER=openai-compatible
AI_BASE_URL=https://router.bynara.id/v1
AI_MODEL=mistral-medium-free
AI_API_KEY=<صاحب حساب خودش اینجا/در مدیر رمز وارد می‌کند>
```

توضیح‌های مهم:

- رمزها را روی خودِ سرور تولید کنید:
  `openssl rand -base64 48` برای هر JWT (دو بار، دو مقدار متفاوت) و
  `openssl rand -hex 32` برای رمز دیتابیس/Redis (هگز یعنی داخل URL نیازی
  به URL-encode ندارد).
- در مسیر Compose تولیدی، `DATABASE_URL` و `REDIS_URL` را خودِ فایل
  Compose از `POSTGRES_*` و `REDIS_PASSWORD` می‌سازد؛ پس آن‌ها را در
  `.env.production` ننویسید. فقط در مسیر PaaS یا دیتابیس مدیریت‌شده است
  که `DATABASE_URL`/`REDIS_URL` را مستقیم از داشبورد ارائه‌دهنده ست
  می‌کنید (قالب‌ها در [env-matrix.md](env-matrix.md)).
- `DOMAIN` دامنهٔ اصلی است و DNS زیردامنه‌های `api.` و `cms.` باید به
  همین سرور اشاره کنند؛ Caddy بر اساس همین متغیر مسیر و گواهی TLS را
  تنظیم می‌کند.
- `NEXT_PUBLIC_API_URL` هنگام **بیلد** CMS داخل باندل می‌نشیند؛ بدون
  `/api/v1` و بدون اسلش انتهایی. تغییرش یعنی بیلد مجدد CMS.
- در مسیر PaaS (گزینهٔ ۳) همین متغیرها را به‌جای فایل، در داشبورد پلتفرم
  و در بخش Secrets وارد کنید؛ متغیرهای محرمانه (`AI_API_KEY`،
  `DATABASE_URL`، `REDIS_URL`، JWTها، `METRICS_TOKEN` و رمزها) در بخش
  Secret و بقیه به‌صورت متغیر عادی.
- این فایل هرگز نباید کامیت شود (در `.gitignore` پوشش داده شده؛ باز هم
  قبل از هر کامیت `git status` را چک کنید).

## ۶) بالا آوردن سرویس‌ها

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.production up -d --build
docker compose -f infra/docker-compose.prod.yml ps
docker compose -f infra/docker-compose.prod.yml logs -f api cms worker
```

- سرویس‌ها: `api` (3000)، `cms` (3001)، `worker` (BullMQ)، `postgres`،
  `redis` و پروکسی Caddy (80/443، صدور خودکار گواهی TLS برای
  `api.example.com` و `cms.example.com`). اگر نام دامنه‌ها در فایل
  Compose از متغیر خوانده می‌شود، همان‌ها را در `.env.production` درست
  ست کرده باشید.
- اگر گواهی صادر نشد، اول DNS و باز بودن پورت‌های 80/443 را بررسی کنید؛
  لاگ Caddy دلیل دقیق را می‌گوید.
- Worker همان متغیرهای API را می‌گیرد (حداقل `DATABASE_URL` و
  `REDIS_URL`)؛ بدون Redis، جاب‌ها (پوش، حذف حساب، کارهای پس‌زمینه) اجرا
  نمی‌شوند و API صادقانه آن‌ها را drop و لاگ می‌کند.

## ۷) مایگریشن و سید اولیه

بعد از سالم شدن دیتابیس، اسکریپت مایگریشن و سید را اجرا کنید:

```bash
bash infra/scripts/migrate-seed.sh
```

این اسکریپت مایگریشن‌های Prisma (از جمله مایگریشن اولیه) را اعمال و
دادهٔ شروع (دوره‌های A1–B1 و بقیهٔ محتوای starter) را سید می‌کند. قبل از
هر مایگریشن روی دیتابیس دارای دادهٔ واقعی، اول بکاپ بگیرید (بخش ۹).

## ۸) تست دود (Smoke Test) و بررسی سلامت

```bash
bash infra/scripts/smoke-test.sh
```

و دستی هم این‌ها را چک کنید:

```bash
# زنده بودن فرایند (بدون وابستگی)
curl -s https://api.example.com/api/v1/health/live
# آمادگی واقعی: دیتابیس و Redis
curl -s https://api.example.com/api/v1/health/ready
```

انتظار: `health/live` پاسخ `{"status":"ok",...}` و `health/ready` پاسخ
`{"status":"ready","checks":{"database":"ok","redis":"ok",...}}` بدهد.
اگر `ready` خطای 503 داد، فیلد `checks` می‌گوید کدام وابستگی مشکل دارد.

بررسی هوش مصنوعی: اندپوینت `GET /api/v1/ai/status` نیازمند ورود کاربر
است (بدون توکن، 401 می‌گیرید و این به معنی خاموش بودن AI نیست). با یک
کاربر تست ثبت‌نام/ورود کنید و سپس:

```bash
curl -s https://api.example.com/api/v1/ai/status \
  -H "Authorization: Bearer <توکن-دسترسی-کاربر-تست>"
```

انتظار: `"configured": true` و در `features` مقدار `chat: true`. اگر
`configured: false` بود، یعنی یکی از `AI_API_KEY` / `AI_BASE_URL` /
`AI_MODEL` به کانتینر API نرسیده است — اول `.env.production` و بعد لاگ
API را چک کنید. در پایان یک پیام چت واقعی از داخل اپ/CMS بفرستید تا
اتصال سرتاسری به bynara ثابت شود.

در نهایت CMS را باز کنید: `https://cms.example.com` باید بالا بیاید و
ورود مدیر کار کند. اگر CMS به API وصل نشد، دو متهم همیشگی:
`NEXT_PUBLIC_API_URL` اشتباه هنگام بیلد، یا نبودن
`https://cms.example.com` در `CORS_ORIGINS`.

## ۹) اتصال اپ موبایل و CMS به API تولیدی

- **CMS:** همان `NEXT_PUBLIC_API_URL=https://api.example.com` که هنگام
  بیلد ست شد. تغییر دامنه یعنی بیلد مجدد ایمیج CMS.
- **موبایل:** متغیر `EXPO_PUBLIC_API_URL` هنگام بیلد EAS داخل اپ می‌نشیند
  (عمومی است و رازی در آن نیست؛ کلید AI هرگز داخل اپ نمی‌رود). در
  `apps/mobile/eas.json` مقدارهای نمونهٔ `*.lingora.example` را با دامنهٔ
  واقعی جایگزین کنید:

  ```text
  EXPO_PUBLIC_API_URL=https://api.example.com
  ```

  بدون `/api/v1` و بدون اسلش انتهایی. بعد از تغییر، بیلد جدید بگیرید؛
  نسخه‌های قبلی اپ همچنان به آدرس قبلی وصل می‌شوند، پس دامنهٔ API را
  بعد از انتشار اپ عوض نکنید (یا آدرس قدیمی را زنده نگه دارید).
- برای کرش‌ریپورت اختیاری: `EXPO_PUBLIC_SENTRY_DSN` و
  `NEXT_PUBLIC_SENTRY_DSN` (شناسهٔ عمومی Sentry) هنگام بیلد.

## ۱۰) بکاپ‌گیری و تست بازیابی

بکاپ بدون تست بازیابی، بکاپ نیست.

```bash
# بکاپ دستی
bash infra/scripts/backup.sh

# بازیابی (روی محیط تست/استیجینگ، نه مستقیم روی تولیدیِ در حال کار)
bash infra/scripts/restore.sh <فایل-بکاپ>
```

- بکاپ روزانه را با کرون روی سرور زمان‌بندی کنید، مثلاً هر شب ساعت ۳:

  ```cron
  0 3 * * * cd /home/<user>/lingora && bash infra/scripts/backup.sh >> /var/log/lingora-backup.log 2>&1
  ```

- یک نسخه از بکاپ را **خارج از همان سرور** نگه دارید (فضای ذخیره‌سازی
  جدا/آبجکت استوریج)؛ اگر سرور از دست برود، بکاپ روی خودش هم از دست
  می‌رود.
- حداقل یک‌بار بازیابی را روی یک دیتابیس جدا تست کنید و بالا آمدن API با
  دادهٔ بازیابی‌شده را ببینید. در مسیر DB مدیریت‌شده/PaaS، بکاپ خودکار
  ارائه‌دهنده را فعال و زمان نگهداری (Retention) آن را بررسی کنید، ولی
  تست بازیابی همچنان با شماست.
- قبل از هر مایگریشن یا آپدیت مهم: بکاپ تازه بگیرید.

## ۱۱) به‌روزرسانی (آپدیت) نسخهٔ جدید

```bash
cd ~/lingora
bash infra/scripts/backup.sh          # بکاپ قبل از آپدیت
git pull
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.production up -d --build
bash infra/scripts/migrate-seed.sh    # اگر مایگریشن جدیدی هست
bash infra/scripts/smoke-test.sh
curl -s https://api.example.com/api/v1/health/ready
```

اگر دیپلوی خودکار با GitHub Actions فعال است
([`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml))،
رمزهای CI (کلید SSH، دسترسی رجیستری و…) فقط در GitHub Secrets قرار
می‌گیرند، نه داخل فایل workflow. در هر دو حالت، ایمیج‌ها را با تگ مشخص
(مثلاً SHA کامیت) نگه دارید تا برگشت ممکن باشد.

## ۱۲) برگشت به نسخهٔ قبل (Rollback)

1. ایمیج قبلی را با تگش دوباره بالا بیاورید (`API_IMAGE`/`CMS_IMAGE` را
   در `.env.production` روی تگ قبلی، مثلاً SHA کامیت قبلی، بگذارید و
   `up -d` کنید) یا کامیت قبلی را checkout و بیلد کنید.
2. اگر آپدیت شامل مایگریشن دیتابیس بوده و نسخهٔ قبلی با اسکیمای جدید
   سازگار نیست، دیتابیس را از بکاپ قبل از آپدیت بازیابی کنید
   (`infra/scripts/restore.sh`). توجه: بازیابی یعنی از دست رفتن داده‌های
   ثبت‌شده بعد از آن بکاپ — این تصمیم را آگاهانه بگیرید.
3. بعد از برگشت، `smoke-test.sh` و `health/ready` را دوباره چک کنید و
   علت برگشت را یادداشت کنید تا آپدیت بعدی همان مشکل را تکرار نکند.

## ۱۳) مانیتورینگ پایه

- **سلامت:** یک سرویس آپتایم‌چک خارجی روی
  `https://api.example.com/api/v1/health/ready` تنظیم کنید تا قطعی را
  قبل از کاربران بفهمید.
- **لاگ:** `docker compose -f infra/docker-compose.prod.yml logs -f api worker`
  و چرخش لاگ Docker را محدود کنید تا دیسک پر نشود.
- **متریک:** `GET /api/v1/metrics` در تولید فقط با
  `Authorization: Bearer <METRICS_TOKEN>` جواب می‌دهد (بدون توکن 503).
  اگر Prometheus/Grafana اجرا می‌کنید، آن‌ها را عمومی نکنید (فقط VPN یا
  تونل SSH) و رمز Grafana را قوی بگذارید. جزئیات:
  [observability.md](observability.md).
- **خطاها:** با ست کردن `SENTRY_DSN` (API) و DSNهای عمومی CMS/موبایل،
  خطاها در Sentry دیده می‌شوند؛ بدون آن‌ها فقط لاگ دارید.
- **دیسک و منابع:** فضای دیسک (بکاپ‌ها و ایمیج‌های قدیمی Docker) و RAM
  را ماهانه چک کنید؛ `docker system prune` را با احتیاط و فقط برای
  ایمیج‌های بلااستفاده اجرا کنید.

## ۱۴) چک‌لیست امنیت قبل از اعلام عمومی

- [ ] کلید AI چرخانده‌شده فقط در مدیر رمز/سرور است؛ هیچ کلیدی در چت،
      گیت، موبایل یا CMS نیست. (`git log -p` و جستجوی `AI_API_KEY` در
      ریپو را یک‌بار بررسی کنید.)
- [ ] رمزهای قوی و یکتا برای Postgres و Redis؛ رمزهای پیش‌فرض توسعهٔ
      محلی (`infra/docker-compose.yml`) هیچ‌جا در تولید استفاده نشده‌اند.
- [ ] JWTهای Access و Refresh متفاوت و هرکدام حداقل ۳۲ کاراکتر
      (`openssl rand -base64 48`).
- [ ] فایروال فقط 22/80/443؛ Postgres، Redis، API، CMS، Prometheus و
      Grafana از اینترنت دیده نمی‌شوند.
- [ ] ورود SSH فقط با کلید؛ رمز عبور SSH بسته است.
- [ ] HTTPS روی هر دو دامنه فعال و ریدایرکت HTTP به HTTPS برقرار است.
- [ ] `CORS_ORIGINS` فقط دامنهٔ واقعی CMS است (نه `*`).
- [ ] `NODE_ENV=production` و `METRICS_TOKEN` ست شده‌اند.
- [ ] CMS تا وقتی احراز هویت کوکی httpOnly (BFF) پیاده نشده، روی شبکهٔ
      محدود/VPN نگه داشته می‌شود (توکن CMS فعلاً در `sessionStorage`
      است — یادداشت داخل `apps/cms/lib/api.ts` را ببینید).
- [ ] بکاپ روزانه + نسخهٔ خارج از سرور + تست بازیابی انجام شده است.
- [ ] ویژگی‌های بدون پیکربندی صادقانه 503 می‌دهند (پرداخت، ایمیل/SMS،
      STT/TTS، پوش) و هیچ‌کدام را قبل از ست کردن متغیرهایش به کاربر
      وعده نداده‌اید؛ فهرست کامل در [env-matrix.md](env-matrix.md).

## عیب‌یابی سریع

| نشانه | علت محتمل | بررسی |
|---|---|---|
| API بالا نمی‌آید، خطای env در لاگ | `DATABASE_URL` خالی یا JWT کوتاه‌تر از ۳۲ کاراکتر | لاگ API؛ `.env.production` |
| `health/ready` خطای 503 و `database: error` | رمز/هاست اشتباه در `DATABASE_URL` یا Postgres بالا نیست | `docker compose ps` و لاگ postgres |
| `redis: disabled` یا جاب‌ها اجرا نمی‌شوند | `REDIS_URL` ست نشده/اشتباه | env کانتینر API و Worker |
| `ai/status` مقدار `configured: false` | یکی از سه متغیر `AI_*` نرسیده | `.env.production`، ری‌استارت API بعد از تغییر env |
| چت AI خطای 503 می‌دهد ولی status درست است | کلید نامعتبر/چرخانده‌شده یا قطعی ارائه‌دهنده | داشبورد bynara، لاگ API (بدون محتوای پیام) |
| CMS لود می‌شود ولی به API وصل نمی‌شود | `NEXT_PUBLIC_API_URL` هنگام بیلد اشتباه یا CORS | بیلد مجدد CMS؛ `CORS_ORIGINS` |
| گواهی TLS صادر نمی‌شود | DNS اشتباه یا پورت 80/443 بسته | `dig`، `ufw status`، لاگ Caddy |
| ایمیل/OTP/پرداخت کار نمی‌کند | عمدی است: ارائه‌دهنده پیکربندی نشده و 503 صادقانه برمی‌گردد | بخش مربوط در [env-matrix.md](env-matrix.md) |

پس از هر تغییر در `.env.production`، سرویس مربوط را ری‌استارت کنید
(`docker compose ... up -d` دوباره)؛ متغیرهای `NEXT_PUBLIC_*` و
`EXPO_PUBLIC_*` علاوه بر ری‌استارت، نیازمند بیلد مجددند.
