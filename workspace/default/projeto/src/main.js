const colors = ['#3498db', '#e74c3c', '#2ecc71', '#9b59b6', '#f39c12', '#1abc9c'];
let currentIndex = 0;

const btn = document.getElementById('colorBtn');

if (btn) {
  btn.addEventListener('click', () => {
    currentIndex = (currentIndex + 1) % colors.length;
    btn.style.backgroundColor = colors[currentIndex];
  });
}
