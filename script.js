// Khởi tạo bản đồ
let map;
let markers = [];
let routeLayer;

// Khởi tạo bản đồ khi trang load
document.addEventListener('DOMContentLoaded', function() {
    initMap();
    setupEventListeners();
});

// Khởi tạo Leaflet map
function initMap() {
    map = L.map('map').setView([21.0285, 105.8542], 13);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);
}

// Setup sự kiện cho các nút
function setupEventListeners() {
    document.getElementById('optimizeBtn').addEventListener('click', optimizeRoute);
    document.getElementById('clearBtn').addEventListener('click', clearAll);
}

// Hàm chuyển địa chỉ thành tọa độ (Geocoding) sử dụng Nominatim API
async function geocodeAddress(address) {
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (data && data.length > 0) {
            return {
                lat: parseFloat(data[0].lat),
                lng: parseFloat(data[0].lon),
                displayName: data[0].display_name
            };
        }
        return null;
    } catch (error) {
        console.error('Lỗi geocoding:', error);
        return null;
    }
}

// Hàm tính khoảng cách giữa 2 điểm (Haversine formula)
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Bán kính Trái Đất (km)
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

// Thuật toán Nearest Neighbor
function nearestNeighborAlgorithm(start, points) {
    const route = [start];
    const unvisited = [...points];
    let current = start;
    let totalDistance = 0;

    while (unvisited.length > 0) {
        let nearestIndex = 0;
        let minDistance = Infinity;

        // Tìm điểm gần nhất chưa thăm
        for (let i = 0; i < unvisited.length; i++) {
            const distance = calculateDistance(
                current.lat, current.lng,
                unvisited[i].lat, unvisited[i].lng
            );
            
            if (distance < minDistance) {
                minDistance = distance;
                nearestIndex = i;
            }
        }

        // Di chuyển đến điểm gần nhất
        current = unvisited[nearestIndex];
        route.push(current);
        totalDistance += minDistance;
        unvisited.splice(nearestIndex, 1);
    }

    // Quay về điểm xuất phát
    totalDistance += calculateDistance(
        current.lat, current.lng,
        start.lat, start.lng
    );
    route.push(start);

    return { route, totalDistance };
}

// Hàm tối ưu tuyến đường
async function optimizeRoute() {
    // Lấy dữ liệu từ input
    const startInput = document.getElementById('startPoint').value.trim();
    const deliveryInput = document.getElementById('deliveryPoints').value.trim();

    if (!startInput || !deliveryInput) {
        alert('Vui lòng nhập đầy đủ thông tin điểm xuất phát và điểm giao hàng!');
        return;
    }

    // Hiển thị loading
    const optimizeBtn = document.getElementById('optimizeBtn');
    const originalText = optimizeBtn.textContent;
    optimizeBtn.textContent = '⏳ Đang xử lý...';
    optimizeBtn.disabled = true;

    try {
        // Chuyển địa chỉ xuất phát thành tọa độ
        const startGeo = await geocodeAddress(startInput);
        if (!startGeo) {
            alert('Không tìm thấy địa chỉ xuất phát! Vui lòng nhập địa chỉ chính xác hơn.');
            optimizeBtn.textContent = originalText;
            optimizeBtn.disabled = false;
            return;
        }

        const startPoint = { 
            lat: startGeo.lat, 
            lng: startGeo.lng, 
            id: 0,
            address: startInput,
            displayName: startGeo.displayName
        };

        // Chuyển các địa chỉ giao hàng thành tọa độ
        const deliveryLines = deliveryInput.split('\n').filter(line => line.trim());
        const deliveryPoints = [];

        for (let i = 0; i < deliveryLines.length; i++) {
            const address = deliveryLines[i].trim();
            
            // Delay nhỏ để tránh spam API
            if (i > 0) await new Promise(resolve => setTimeout(resolve, 500));
            
            const geo = await geocodeAddress(address);
            
            if (!geo) {
                alert(`Không tìm thấy địa chỉ: "${address}"\nVui lòng kiểm tra lại!`);
                optimizeBtn.textContent = originalText;
                optimizeBtn.disabled = false;
                return;
            }
            
            deliveryPoints.push({ 
                lat: geo.lat, 
                lng: geo.lng, 
                id: i + 1,
                address: address,
                displayName: geo.displayName
            });
        }

        if (deliveryPoints.length === 0) {
            alert('Vui lòng nhập ít nhất 1 điểm giao hàng!');
            optimizeBtn.textContent = originalText;
            optimizeBtn.disabled = false;
            return;
        }

        // Xóa các marker và route cũ
        clearMap();

        // Chạy thuật toán Nearest Neighbor
        const { route, totalDistance } = nearestNeighborAlgorithm(startPoint, deliveryPoints);

        // Vẽ route trên bản đồ
        drawRoute(route);

        // Hiển thị kết quả
        displayResults(route, totalDistance);

        // Gửi dữ liệu đến n8n (nếu cần)
        sendToN8N(route, totalDistance);

    } catch (error) {
        alert('Có lỗi xảy ra: ' + error.message);
        console.error(error);
    } finally {
        optimizeBtn.textContent = originalText;
        optimizeBtn.disabled = false;
    }
}

// Vẽ tuyến đường trên bản đồ
function drawRoute(route) {
    const latlngs = route.map(point => [point.lat, point.lng]);

    // Vẽ đường đi
    routeLayer = L.polyline(latlngs, {
        color: '#667eea',
        weight: 4,
        opacity: 0.8
    }).addTo(map);

    // Thêm marker cho điểm xuất phát
    const startIcon = L.divIcon({
        className: 'custom-icon',
        html: '<div style="font-size: 30px;">📍</div>',
        iconSize: [30, 30]
    });

    const startMarker = L.marker([route[0].lat, route[0].lng], { icon: startIcon })
        .bindPopup(`<b>Điểm xuất phát (Kho hàng)</b><br>${route[0].address}`)
        .addTo(map);
    markers.push(startMarker);

    // Thêm marker cho các điểm giao hàng
    for (let i = 1; i < route.length - 1; i++) {
        const deliveryIcon = L.divIcon({
            className: 'custom-icon',
            html: `<div style="font-size: 25px;">📦</div>`,
            iconSize: [25, 25]
        });

        const marker = L.marker([route[i].lat, route[i].lng], { icon: deliveryIcon })
            .bindPopup(`<b>Điểm ${i}</b><br>Thứ tự: ${i}<br>${route[i].address}`)
            .addTo(map);
        markers.push(marker);
    }

    // Fit map để hiện tất cả điểm
    map.fitBounds(routeLayer.getBounds(), { padding: [50, 50] });
}

// Hiển thị kết quả
function displayResults(route, totalDistance) {
    document.getElementById('totalDistance').textContent = totalDistance.toFixed(2) + ' km';
    document.getElementById('pointCount').textContent = route.length - 2; // Trừ điểm xuất phát và điểm quay về

    // Hiển thị thứ tự tối ưu với địa chỉ
    let routeOrder = `<div style="margin-bottom: 10px;"><strong>Xuất phát:</strong> ${route[0].address}</div>`;
    
    for (let i = 1; i < route.length - 1; i++) {
        routeOrder += `<div style="margin-bottom: 8px;">↓<br><strong>Điểm ${i}:</strong> ${route[i].address}</div>`;
    }
    
    routeOrder += `<div style="margin-top: 10px;">↓<br><strong>Quay về:</strong> ${route[0].address}</div>`;

    document.getElementById('routeOrder').innerHTML = routeOrder;
    document.getElementById('results').classList.remove('hidden');
}

// Gửi dữ liệu đến n8n webhook
async function sendToN8N(route, totalDistance) {
    const webhookURL = 'https://dwightq123.app.n8n.cloud/webhook/vrp-route';

    const data = {
        route: route.map(point => ({
            address: point.address,
            lat: point.lat,
            lng: point.lng
        })),
        totalDistance: totalDistance.toFixed(2),
        numberOfPoints: route.length - 2,
        timestamp: new Date().toISOString()
    };

    try {
        const response = await fetch(webhookURL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });
        
        if (response.ok) {
            console.log('✅ Đã gửi dữ liệu đến n8n thành công');
        } else {
            console.log('⚠️ n8n trả về status:', response.status);
        }
    } catch (error) {
        console.error('❌ Lỗi gửi đến n8n:', error);
    }
}

// Xóa map
function clearMap() {
    // Xóa markers
    markers.forEach(marker => map.removeLayer(marker));
    markers = [];

    // Xóa route
    if (routeLayer) {
        map.removeLayer(routeLayer);
        routeLayer = null;
    }
}

// Xóa tất cả
function clearAll() {
    clearMap();
    document.getElementById('deliveryPoints').value = '';
    document.getElementById('results').classList.add('hidden');
    map.setView([21.0285, 105.8542], 13);
}
