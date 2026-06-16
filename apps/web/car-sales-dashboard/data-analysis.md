# Data Analysis Report

## Dataset Overview
- **File**: quikr_car.csv
- **Rows**: 892 car listings
- **Columns**: 6 (name, company, year, Price, kms_driven, fuel_type)

## Data Quality Issues
1. **Price column**: Contains "Ask For Price" text entries mixed with numeric values in Indian format (lakhs)
2. **kms_driven**: Has "kms" suffix that needs removal, 52 null values
3. **fuel_type**: 55 null values

## Key Statistics

### Top Car Companies by Listing Count
1. Maruti: 235 listings
2. Hyundai: 145 listings
3. Mahindra: 100 listings
4. Tata: 74 listings
5. Honda: 61 listings
6. Toyota: 39 listings
7. Chevrolet: 35 listings
8. Renault: 34 listings
9. Ford: 31 listings
10. Volkswagen: 20 listings

### Fuel Type Distribution
- Petrol and Diesel are the main fuel types
- Some null values need handling

### Year Range
- Cars from approximately 2006 to 2018

## Recommended Visualizations

1. **Bar Chart**: Top 10 Car Brands by Count
2. **Line Chart**: Average Price Trend by Year
3. **Pie Chart**: Fuel Type Distribution
4. **Histogram**: Price Distribution
5. **Scatter Plot**: Price vs Kilometers Driven
