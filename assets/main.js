import 'swiper/css'
import './main.css'
import headerTemplate from './components/header/header.html?raw'
import menuTemplate from './components/menu/menu.html?raw'
import mobileMenuTemplate from './components/mobile-menu/mobile-menu.html?raw'
import heroTemplate from './components/hero/hero.html?raw'
import promoBannerTemplate from './components/promo-banner/promo-banner.html?raw'
import servicesTemplate from './components/services/services.html?raw'
import aboutTemplate from './components/about/about.html?raw'
import breadcrumbsTemplate from './components/breadcrumbs/breadcrumbs.html?raw'
import serviceBreadcrumbsTemplate from './components/breadcrumbs/service-breadcrumbs.html?raw'
import guaranteesBreadcrumbsTemplate from './components/breadcrumbs/guarantees-breadcrumbs.html?raw'
import multimediaBreadcrumbsTemplate from './components/breadcrumbs/multimedia-breadcrumbs.html?raw'
import offersBreadcrumbsTemplate from './components/breadcrumbs/offers-breadcrumbs.html?raw'
import blogBreadcrumbsTemplate from './components/breadcrumbs/blog-breadcrumbs.html?raw'
import articleBreadcrumbsTemplate from './components/breadcrumbs/article-breadcrumbs.html?raw'
import contactsBreadcrumbsTemplate from './components/breadcrumbs/contacts-breadcrumbs.html?raw'
import vacancyMasterBreadcrumbsTemplate from './components/breadcrumbs/vacancy-master-breadcrumbs.html?raw'
import multimediaGalleryTemplate from './components/multimedia-gallery/multimedia-gallery.html?raw'
import vacancyGalleryTemplate from './components/multimedia-gallery/vacancy-gallery.html?raw'
import serviceCardsTemplate from './components/service-cards/service-cards.html?raw'
import serviceDescriptionTemplate from './components/service-description/service-description.html?raw'
import guaranteesDescriptionTemplate from './components/guarantees-description/guarantees-description.html?raw'
import guaranteesTermsTemplate from './components/guarantees-terms/guarantees-terms.html?raw'
import guaranteesExclusionsTemplate from './components/guarantees-exclusions/guarantees-exclusions.html?raw'
import guaranteesClaimsTemplate from './components/guarantees-claims/guarantees-claims.html?raw'
import completedWorksTemplate from './components/completed-works/completed-works.html?raw'
import faqTemplate from './components/faq/faq.html?raw'
import offersTemplate from './components/offers/offers.html?raw'
import blogTemplate from './components/blog/blog.html?raw'
import articleTemplate from './components/article/article.html?raw'
import articleRelatedTemplate from './components/article/article-related.html?raw'
import aboutServiceTemplate from './components/about-service/about-service.html?raw'
import certificatesTemplate from './components/certificates/certificates.html?raw'
import equipmentTemplate from './components/equipment/equipment.html?raw'
import serviceBannerTemplate from './components/service-banner/service-banner.html?raw'
import vacanciesTemplate from './components/vacancies/vacancies.html?raw'
import vacancyFormTemplate from './components/vacancies/vacancy-form.html?raw'
import vacancyDetailTemplate from './components/vacancy-detail/vacancy-detail.html?raw'
import serviceReviewTemplate from './components/service-review/service-review.html?raw'
import repairBookingTemplate from './components/repair-booking/repair-booking.html?raw'
import videoReviewsTemplate from './components/video-reviews/video-reviews.html?raw'
import customerReviewsTemplate from './components/customer-reviews/customer-reviews.html?raw'
import contactsTemplate from './components/contacts/contacts.html?raw'
import contactVideoTemplate from './components/contact-video/contact-video.html?raw'
import footerTemplate from './components/footer/footer.html?raw'
import siteSearchTemplate from './components/site-search/site-search.html?raw'
import requestModalTemplate from './components/request-modal/request-modal.html?raw'
import { injectComponents } from './components/inject.js'
import { initHeaderMenu } from './components/header/header.js'
import { initDesktopMenu } from './components/menu/menu.js'
import { initServices } from './components/services/services.js'
import { initServiceCards } from './components/service-cards/service-cards.js'
import { initCompletedWorks } from './components/completed-works/completed-works.js'
import { initFaq } from './components/faq/faq.js'
import { initOffers } from './components/offers/offers.js'
import { initBlog } from './components/blog/blog.js'
import { initArticle } from './components/article/article.js'
import { initCertificates } from './components/certificates/certificates.js'
import { initEquipment } from './components/equipment/equipment.js'
import { initMultimediaGallery } from './components/multimedia-gallery/multimedia-gallery.js'
import { initVacancies } from './components/vacancies/vacancies.js'
import { initServiceReview } from './components/service-review/service-review.js'
import { initRepairBooking } from './components/repair-booking/repair-booking.js'
import { initVideoReviews } from './components/video-reviews/video-reviews.js'
import { initContactVideo } from './components/contact-video/contact-video.js'
import { initCustomerReviews } from './components/customer-reviews/customer-reviews.js'
import { initSiteSearch } from './components/site-search/site-search.js'
import { initRequestModal } from './components/request-modal/request-modal.js'

injectComponents({
  header: headerTemplate,
  menu: menuTemplate,
  hero: heroTemplate,
  'promo-banner': promoBannerTemplate,
  services: servicesTemplate,
  about: aboutTemplate,
  breadcrumbs: breadcrumbsTemplate,
  'service-breadcrumbs': serviceBreadcrumbsTemplate,
  'guarantees-breadcrumbs': guaranteesBreadcrumbsTemplate,
  'multimedia-breadcrumbs': multimediaBreadcrumbsTemplate,
  'offers-breadcrumbs': offersBreadcrumbsTemplate,
  'blog-breadcrumbs': blogBreadcrumbsTemplate,
  'article-breadcrumbs': articleBreadcrumbsTemplate,
  'contacts-breadcrumbs': contactsBreadcrumbsTemplate,
  'vacancy-master-breadcrumbs': vacancyMasterBreadcrumbsTemplate,
  'multimedia-gallery': multimediaGalleryTemplate,
  'vacancy-gallery': vacancyGalleryTemplate,
  'service-cards': serviceCardsTemplate,
  'service-description': serviceDescriptionTemplate,
  'guarantees-description': guaranteesDescriptionTemplate,
  'guarantees-terms': guaranteesTermsTemplate,
  'guarantees-exclusions': guaranteesExclusionsTemplate,
  'guarantees-claims': guaranteesClaimsTemplate,
  'completed-works': completedWorksTemplate,
  faq: faqTemplate,
  offers: offersTemplate,
  blog: blogTemplate,
  article: articleTemplate,
  'article-related': articleRelatedTemplate,
  'about-service': aboutServiceTemplate,
  certificates: certificatesTemplate,
  equipment: equipmentTemplate,
  'service-banner': serviceBannerTemplate,
  vacancies: vacanciesTemplate,
  'vacancy-detail': vacancyDetailTemplate,
  'service-review': serviceReviewTemplate,
  'repair-booking': repairBookingTemplate,
  'video-reviews': videoReviewsTemplate,
  'customer-reviews': customerReviewsTemplate,
  contacts: contactsTemplate,
  'contact-video': contactVideoTemplate,
  footer: footerTemplate,
  'site-search': siteSearchTemplate,
  'request-modal': requestModalTemplate,
  'mobile-menu': mobileMenuTemplate
})

injectComponents({ 'vacancy-form': vacancyFormTemplate })

document.querySelector('.footer')?.addEventListener('click', (event) => {
  if (event.target.closest('[data-placeholder-link]')) event.preventDefault()
})

if (document.body.dataset.page === 'about-service') {
  document.querySelector('.certificates')?.classList.add('certificates--about-service')
}

if (document.body.dataset.page === 'service') {
  document.querySelector('.repair-booking')?.classList.add('repair-booking--service')
}

if (document.body.dataset.page === 'contacts') {
  const contacts = document.querySelector('.contacts')
  contacts?.classList.add('contacts--page')
  contacts?.querySelector('.contacts__heading')?.remove()
  contacts?.querySelector('.contacts__content')?.classList.add('contacts__content--page')
  contacts?.querySelector('.contacts__card')?.classList.add('contacts__card--page')
}

if (document.body.dataset.page) {
  document.querySelectorAll('.menu a[href^="#"], .mobile-menu a[href^="#"], .footer a[href^="#"]').forEach((link) => {
    if (link.hasAttribute('data-placeholder-link')) return
    if (link.matches('.mobile-menu__button--request, .mobile-menu__button--business')) return
    link.href = `./index.html${link.getAttribute('href')}`
  })
}

initHeaderMenu()
initDesktopMenu()
initServices()
initServiceCards()
initCompletedWorks()
initFaq()
initOffers()
initBlog()
initArticle()
initCertificates()
initEquipment()
initMultimediaGallery()
initVacancies()
initServiceReview()
initRepairBooking()
initVideoReviews()
initContactVideo()
initCustomerReviews()
initSiteSearch()
initRequestModal()
