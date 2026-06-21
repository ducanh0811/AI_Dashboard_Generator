# Đánh giá và phản biện Data Analyzer

## Hiện trạng

### Khả năng hiện tại

* Phân tích bảng đơn
* Thống kê mô tả
* Phân tích tương quan
* Phân tích groupby
* Đề xuất biểu đồ

## Hạn chế

### 1. Chưa hỗ trợ nhiều bảng

Hiện tại chỉ nhận một file dữ liệu.

Ảnh hưởng:

* Không phân tích được hệ thống dữ liệu thực tế.
* Không khai thác được dữ liệu quan hệ.

### 2. Chưa phát hiện quan hệ dữ liệu

Thiếu:

* Primary Key
* Foreign Key
* Relationship Mapping

### 3. Chưa tự động khám phá KPI

Thiếu:

* Revenue
* AOV
* CLV
* Retention Rate

### 4. Chưa tạo Cross-table Insights

Ví dụ:

* Top Customers
* Top Products
* Revenue by Category

### 5. Chưa có cơ chế tự đánh giá chất lượng

Agent hiện tại trả kết quả trực tiếp nhưng không kiểm tra:

* KPI có bị thiếu không
* Insight có đủ bằng chứng không
* Có bỏ sót bảng dữ liệu không

---

# Đề xuất cải tiến

## Data Analyzer v2

Bổ sung:

* Multi-table Analysis
* Schema Discovery
* Relationship Discovery
* KPI Discovery
* Join Strategy
* Cross-table Insights

### Tools sử dụng

* pandas-analyze

Lý do:

* Phân tích dữ liệu
* Thống kê mô tả
* Correlation
* Groupby
* KPI Aggregation

---

# Reviewer Agent

## Mục tiêu

Tự đánh giá kết quả từ Data Analyzer.

## Nhiệm vụ

* Kiểm tra độ đầy đủ
* Kiểm tra KPI
* Kiểm tra Cross-table Analysis
* Kiểm tra Insight Quality
* Kiểm tra Visualization Quality

## Kết quả

* Điểm đánh giá
* Danh sách lỗi
* Đề xuất cải thiện

## PASS

* Điểm >= 80

## FAIL

* Thiếu KPI quan trọng
* Insight không có số liệu hỗ trợ
* Không sử dụng dữ liệu liên bảng khi có thể
