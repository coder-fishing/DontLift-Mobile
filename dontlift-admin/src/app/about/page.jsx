import './about.css';
export const metadata = { title: 'DontLift | Đặt điện thoại xuống', description: 'Tập trung một mình hoặc cùng bạn bè với DontLift.' };
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { siteConfig } from './site-config';

const features = [
  {
    id: 'solo',
    name: 'Solo',
    title: 'Giữ nhịp tập trung',
    description: 'Chọn thời lượng và úp điện thoại xuống. DontLift ghi nhận lần nhấc máy và tổng kết phiên để bạn xem lại.',
  },
  {
    id: 'group',
    name: 'Phòng nhóm',
    title: 'Cùng vào một phòng',
    description: 'Gửi PIN hoặc mã QR cho bạn bè để bắt đầu phiên nhóm. Mọi người có thể xem điểm của mình và kết quả chung sau khi phiên kết thúc.',
  },
  {
    id: 'bill',
    name: 'Chia hóa đơn',
    title: 'Chia hóa đơn sau buổi gặp',
    description: 'Host có thể quét hóa đơn để lấy gợi ý số tiền, lưu ảnh và công bố phần chia. Thành viên xem số tiền của mình rồi chuyển khoản bằng VietQR.',
  },
];

const platforms = [
  { id: 'android', name: 'Android' },
  { id: 'ios', name: 'iOS' },
];

function screenshotPath(id) {
  const file = siteConfig.screenshots[id];
  if (!/^\/assets\/[\w-]+\.(avif|webp|png|jpe?g)$/i.test(file)) return null;
  return existsSync(join(process.cwd(), 'public', file.slice(1))) ? file : null;
}

function downloadLink(id) {
  const url = URL.parse(siteConfig.downloads[id]);
  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : null;
}

export default function HomePage() {
  const heroImage = screenshotPath('hero');
  return (
    <div lang="vi" className="about-site">
      <a className="skip-link" href="#main">Đến nội dung</a>
      <header className="site-header shell" id="top">
        <a className="brand" href="#top">
          <img src="/assets/dontlift-mark.png" width="36" height="36" alt="" />
          DontLift
        </a>
        <nav aria-label="Điều hướng chính">
          <a className="nav-feature" href="#features">Tính năng</a>
          <a className="button button--outline" href="#download">Tải ứng dụng</a>
        </nav>
      </header>

      <main id="main" tabIndex={-1}>
        <section className="hero shell" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">Đặt điện thoại xuống. <span>Tập trung cùng nhau.</span></h1>
            <p>Bắt đầu phiên tập trung, úp điện thoại xuống và dành thời gian cho việc trước mắt. Bạn có thể tạo phòng với bạn bè và chia hóa đơn sau buổi gặp.</p>
            <a className="button button--primary" href="#download">Xem cách tải DontLift <span aria-hidden="true">↓</span></a>
          </div>
          <figure className="hero-art">
            <div className="phone">
              <div className="phone-screen">
                {heroImage ? (
                  <img className="screenshot screenshot--ready" src={heroImage} alt="Giao diện ứng dụng DontLift" />
                ) : (
                  <div className="phone-placeholder">
                    <img src="/assets/dontlift-mark.png" width="74" height="74" alt="" />
                    <span>Ảnh ứng dụng sắp có</span>
                  </div>
                )}
              </div>
            </div>
          </figure>
        </section>

        <section className="features shell" id="features" aria-labelledby="features-title">
          <h2 id="features-title">Một mình hay cùng bạn bè?</h2>
          <div className="feature-list">
            {features.map(({ id, name, title, description }) => {
              const image = screenshotPath(id);
              return (
                <article className="feature" key={id}>
                  <div className="feature-copy">
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </div>
                  <figure className="feature-media">
                    {image ? (
                      <img className="screenshot screenshot--ready" src={image} alt={`Màn hình ${name} trong DontLift`} loading="lazy" />
                    ) : (
                      <figcaption>Ảnh màn hình {name} sắp có</figcaption>
                    )}
                  </figure>
                </article>
              );
            })}
          </div>
        </section>

        <section className="download shell" id="download" aria-labelledby="download-title">
          <div className="download-panel">
            <h2 id="download-title">Tải DontLift</h2>
            <ul className="platforms">
              {platforms.map(({ id, name }) => {
                const href = downloadLink(id);
                return (
                  <li key={id}>
                    <span>{name}</span>
                    {href ? (
                      <a className="button button--primary" href={href}>Tải cho {name}</a>
                    ) : (
                      <span className="platform-status">Sắp có</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      </main>
      <footer className="site-footer shell"><a href="#top">DontLift <span aria-hidden="true">↑</span></a></footer>
    </div>
  );
}

