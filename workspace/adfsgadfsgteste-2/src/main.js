import './style.css';

// Cores para alternar ao clicar no botão
const colors = ['#1e1b4b', '#064e3b', '#701a75', '#78350f', '#18181b', '#0f172a'];
let colorIndex = 0;

const colorBtn = document.getElementById('colorBtn');
if (colorBtn) {
  colorBtn.addEventListener('click', () => {
    colorIndex = (colorIndex + 1) % colors.length;
    document.body.style.backgroundColor = colors[colorIndex];
  });
}

// Manipulação do formulário
const contactForm = document.getElementById('contactForm');
const formFeedback = document.getElementById('formFeedback');

if (contactForm && formFeedback) {
  contactForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('name').value;
    
    formFeedback.textContent = `Obrigado, ${name}! Sua mensagem foi enviada com sucesso.`;
    formFeedback.className = 'success-msg';
    
    contactForm.reset();
  });
}
