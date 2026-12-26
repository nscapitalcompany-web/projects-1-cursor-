import { WHATSAPP_URL } from "../lib/format.js";

export function LandingContent() {
  return (
    <>
      <section className="hero">
        <div className="hero-media" aria-hidden="true">
          <img src="/hero-office.jpg" alt="" width="1920" height="1080" />
          <div className="hero-veil" />
        </div>
        <div className="hero-layout">
          <div className="hero-content">
            <p className="brand">NS Capital</p>
            <h1>Финансовый консалтинг для бизнеса</h1>
            <p className="lede">
              Помогаем собственникам контролировать деньги, увеличивать прибыль и выстраивать финансовую систему
              бизнеса.
            </p>
            <p className="hero-tags">
              Финансовая диагностика · Управленческий учёт · Оптимизация затрат · Бюджетирование и планирование · CFO
              на аутсорсинге
            </p>
            <div className="cta-group">
              <a className="btn btn-beige" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                Получить финансовую диагностику
              </a>
            </div>
            <p className="hero-geo">Астана · Алматы · Работа по всему Казахстану</p>
          </div>

          <aside className="hero-dashboard" aria-hidden="true">
            <div className="dash-head">
              <span>Финансовый обзор</span>
              <span>NS Capital</span>
            </div>
            <div className="dash-grid">
              <div>
                <span>Выручка</span>
                <strong>125 млн ₸</strong>
              </div>
              <div>
                <span>EBITDA</span>
                <strong>18,5 млн ₸</strong>
              </div>
              <div>
                <span>Рентабельность</span>
                <strong>14,8%</strong>
              </div>
              <div>
                <span>Cash Flow</span>
                <strong className="positive">+7,2 млн ₸</strong>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <section className="section problem" id="problem">
        <div className="section-inner">
          <p className="eyebrow">Проблема</p>
          <h2>Бизнес растёт, а управлять финансами становится всё сложнее?</h2>
          <ul className="problem-list">
            <li className="reveal">
              Выручка увеличивается, но собственник не понимает, почему денег постоянно не хватает.
            </li>
            <li className="reveal">Прибыль есть на бумаге, но на счёте денег меньше, чем ожидалось.</li>
            <li className="reveal">Расходы растут быстрее бизнеса.</li>
            <li className="reveal">Нет единой финансовой отчётности.</li>
            <li className="reveal">Решения принимаются на основании бухгалтерских данных и интуиции.</li>
            <li className="reveal">Собственник не знает, какие направления действительно приносят прибыль.</li>
          </ul>
          <p className="section-punch reveal">Если вам знакомы эти ситуации — бизнесу нужна финансовая система.</p>
        </div>
      </section>

      <section className="section solution" id="solution">
        <div className="section-inner">
          <p className="eyebrow">Решение</p>
          <h2>Мы превращаем финансовые данные в систему управления бизнесом</h2>
          <p className="section-lede">Не просто собираем отчёты, а показываем:</p>
          <div className="solution-grid">
            <article className="reveal">
              <h3>Сколько зарабатывает бизнес</h3>
              <p>Фактическая прибыль, рентабельность и результат по направлениям.</p>
            </article>
            <article className="reveal">
              <h3>Куда уходят деньги</h3>
              <p>Структура расходов, платежи, обязательства и денежные потоки.</p>
            </article>
            <article className="reveal">
              <h3>Где теряется прибыль</h3>
              <p>Находим перерасходы, неэффективные направления и финансовые потери.</p>
            </article>
            <article className="reveal">
              <h3>Что делать дальше</h3>
              <p>Формируем конкретные финансовые решения и план действий.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section services" id="services">
        <div className="section-inner">
          <p className="eyebrow">Услуги</p>
          <h2>Финансовые решения для бизнеса на каждом этапе развития</h2>
          <ul className="service-list">
            <li className="reveal">
              <span className="service-index">01</span>
              <div>
                <h3>Финансовая диагностика</h3>
                <p>
                  Анализируем финансовое состояние бизнеса и определяем основные проблемы и точки роста.
                </p>
                <p className="service-result">
                  Результат: собственник получает объективную картину финансового состояния компании.
                </p>
                <a className="text-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Узнать подробнее
                </a>
              </div>
            </li>
            <li className="reveal">
              <span className="service-index">02</span>
              <div>
                <h3>Внедрение управленческого учёта</h3>
                <p>Создаём систему отчётности, которая показывает реальную экономику бизнеса.</p>
                <p className="service-meta">
                  P&amp;L · Cash Flow · Управленческий баланс · Аналитика по направлениям · План-факт
                </p>
                <a className="text-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Узнать подробнее
                </a>
              </div>
            </li>
            <li className="reveal">
              <span className="service-index">03</span>
              <div>
                <h3>Помощь в автоматизации учёта</h3>
                <p>
                  Сопровождаем автоматизацию учёта: помогаем выбрать подход, поставить задачу подрядчикам или команде,
                  проверить логику отчётов и довести систему до рабочего результата без потери контроля над цифрами.
                </p>
                <p className="service-result">Итог: понятный процесс автоматизации и поддержка на каждом этапе.</p>
                <a className="text-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Узнать подробнее
                </a>
              </div>
            </li>
            <li className="reveal">
              <span className="service-index">04</span>
              <div>
                <h3>Финансовые модели</h3>
                <p>Рассчитываем экономику новых проектов, расширения бизнеса и инвестиционных проектов.</p>
                <a className="text-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Рассчитать стоимость
                </a>
              </div>
            </li>
            <li className="reveal">
              <span className="service-index">05</span>
              <div>
                <h3>Финансовый директор на аутсорсинге</h3>
                <p>
                  Берём на себя функцию финансового директора без необходимости создавать полноценный финансовый
                  департамент.
                </p>
                <a className="text-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Получить консультацию
                </a>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section className="section owner" id="owner">
        <div className="section-inner">
          <p className="eyebrow">Результат</p>
          <h2>После внедрения финансовой системы вы будете видеть бизнес в цифрах</h2>
          <ul className="owner-grid">
            <li className="reveal">
              <strong>Прибыль</strong>
              <span>Сколько компания реально зарабатывает.</span>
            </li>
            <li className="reveal">
              <strong>Деньги</strong>
              <span>Сколько денег есть и сколько потребуется в будущем.</span>
            </li>
            <li className="reveal">
              <strong>Рентабельность</strong>
              <span>Какие направления наиболее эффективны.</span>
            </li>
            <li className="reveal">
              <strong>План</strong>
              <span>Какие финансовые показатели необходимо достигнуть.</span>
            </li>
            <li className="reveal">
              <strong>Риски</strong>
              <span>Где могут возникнуть финансовые проблемы.</span>
            </li>
            <li className="reveal">
              <strong>Точки роста</strong>
              <span>За счёт чего можно увеличить прибыль.</span>
            </li>
          </ul>
        </div>
      </section>

      <section className="section process" id="process">
        <div className="section-inner">
          <p className="eyebrow">Как мы работаем</p>
          <h2>От финансового хаоса к управляемому бизнесу</h2>
          <ol className="process-list">
            <li className="reveal">
              <span>01</span>
              <div>
                <strong>Диагностика</strong>
                <p>Изучаем текущую финансовую ситуацию.</p>
              </div>
            </li>
            <li className="reveal">
              <span>02</span>
              <div>
                <strong>Анализ</strong>
                <p>Находим основные проблемы и причины отклонений.</p>
              </div>
            </li>
            <li className="reveal">
              <span>03</span>
              <div>
                <strong>Настройка учёта</strong>
                <p>Создаём управленческую отчётность и необходимые инструменты.</p>
              </div>
            </li>
            <li className="reveal">
              <span>04</span>
              <div>
                <strong>Контроль</strong>
                <p>Формируем систему регулярного контроля и отчётности для собственника.</p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="section cases" id="cases">
        <div className="section-inner">
          <p className="eyebrow">Кейсы</p>
          <h2>Результат финансового консалтинга должен измеряться цифрами</h2>
          <div className="cases-grid">
            <article className="case reveal">
              <p className="case-label">Кейс №1</p>
              <h3>Производственный бизнес</h3>
              <p className="case-problem">
                <span>Проблема:</span> рост выручки при снижении прибыли.
              </p>
              <p className="case-sub">Что сделали:</p>
              <ul>
                <li>провели финансовую диагностику;</li>
                <li>разделили расходы на постоянные и переменные;</li>
                <li>рассчитали прибыльность направлений;</li>
                <li>выявили убыточные позиции;</li>
                <li>внедрили план-факт анализ.</li>
              </ul>
              <p className="case-result">
                Результат: <strong>+20% операционной прибыли</strong>
              </p>
            </article>
            <article className="case reveal">
              <p className="case-label">Кейс №2</p>
              <h3>Общепит</h3>
              <p className="case-problem">
                <span>Проблема:</span> высокая выручка, но недостаточная прибыль.
              </p>
              <p className="case-sub">Что сделали:</p>
              <ul>
                <li>рассчитали Food Cost;</li>
                <li>проанализировали коммерческие расходы;</li>
                <li>выявили потери и списания;</li>
                <li>рассчитали прибыльность меню;</li>
                <li>настроили финансовый контроль.</li>
              </ul>
              <p className="case-result">
                Результат: <strong>−30% затрат</strong> и <strong>+6 000 000 ₸ прибыли</strong>
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section audience" id="audience">
        <div className="section-inner">
          <p className="eyebrow">Для кого</p>
          <h2>Кому нужен финансовый консалтинг</h2>
          <ul className="audience-list">
            <li className="reveal">
              <strong>Собственникам</strong>
              <span>Которые хотят контролировать бизнес через цифры.</span>
            </li>
            <li className="reveal">
              <strong>Растущим компаниям</strong>
              <span>Когда старой системы учёта уже недостаточно.</span>
            </li>
            <li className="reveal">
              <strong>Компаниям с оборотом от 100 млн ₸</strong>
              <span>Когда финансовое управление становится отдельной функцией.</span>
            </li>
            <li className="reveal">
              <strong>Бизнесу с кассовыми разрывами</strong>
              <span>Когда денег постоянно не хватает несмотря на наличие продаж.</span>
            </li>
            <li className="reveal">
              <strong>Компаниям, планирующим расширение</strong>
              <span>Когда необходимо рассчитать экономику нового проекта.</span>
            </li>
            <li className="reveal">
              <strong>Компаниям без финансового директора</strong>
              <span>Когда полноценный финансовый директор в штате пока экономически нецелесообразен.</span>
            </li>
          </ul>
        </div>
      </section>

      <section className="section formats" id="formats">
        <div className="section-inner">
          <p className="eyebrow">Форматы</p>
          <h2>Выберите необходимый уровень финансовой поддержки</h2>
          <ul className="format-list">
            <li className="reveal">
              <h3>Диагностика</h3>
              <p>Разовый анализ бизнеса.</p>
              <p className="price">От 50 000 ₸</p>
            </li>
            <li className="reveal">
              <h3>Внедрение</h3>
              <p>Построение управленческого учёта и финансовой системы.</p>
              <p className="price">От 300 000 ₸</p>
            </li>
            <li className="reveal">
              <h3>Сопровождение</h3>
              <p>Регулярное финансовое управление и аналитика.</p>
              <p className="price">От 100 000 ₸ / месяц</p>
            </li>
            <li className="reveal">
              <h3>CFO на аутсорсинге</h3>
              <p>Функция финансового директора для бизнеса.</p>
              <p className="price">Стоимость рассчитывается индивидуально</p>
            </li>
          </ul>
          <div className="cta-group formats-cta">
            <a className="btn btn-beige" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              Получить предложение
            </a>
          </div>
        </div>
      </section>

      <section className="section why" id="why">
        <div className="section-inner">
          <p className="eyebrow">Почему мы</p>
          <h2>Мы не просто готовим финансовые отчёты</h2>
          <ol className="why-list">
            <li className="reveal">
              <span>01</span>
              <div>
                <strong>Говорим на языке бизнеса</strong>
                <p>Не перегружаем собственника сложной финансовой терминологией.</p>
              </div>
            </li>
            <li className="reveal">
              <span>02</span>
              <div>
                <strong>Работаем с причинами</strong>
                <p>Не просто показываем отклонение — ищем, почему оно произошло.</p>
              </div>
            </li>
            <li className="reveal">
              <span>03</span>
              <div>
                <strong>Фокусируемся на деньгах</strong>
                <p>Связываем финансовые показатели с реальным денежным потоком бизнеса.</p>
              </div>
            </li>
            <li className="reveal">
              <span>04</span>
              <div>
                <strong>Даём решения</strong>
                <p>Каждый анализ заканчивается конкретными рекомендациями.</p>
              </div>
            </li>
            <li className="reveal">
              <span>05</span>
              <div>
                <strong>Строим систему</strong>
                <p>Наша задача — сделать бизнес управляемым не на один месяц, а на постоянной основе.</p>
              </div>
            </li>
          </ol>
        </div>
      </section>
    </>
  );
}

export function ContactSection() {
  return (
    <section className="section contact" id="contact">
      <div className="section-inner contact-inner">
        <p className="eyebrow">Контакты</p>
        <h2>Финансовый консалтинг для бизнеса</h2>
        <p className="section-lede">Алматы · Астана · Казахстан</p>
        <ul className="contact-list">
          <li>
            <span>Телефон</span>
            <a href="tel:+77777700915">+7 777 770 09 15</a>
          </li>
          <li>
            <span>WhatsApp</span>
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              +7 777 770 09 15
            </a>
          </li>
          <li>
            <span>E-mail</span>
            <a href="mailto:nstcompany@mail.ru">nstcompany@mail.ru</a>
          </li>
        </ul>
        <div className="cta-group">
          <a className="btn btn-beige" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Получить консультацию
          </a>
        </div>
      </div>
    </section>
  );
}
